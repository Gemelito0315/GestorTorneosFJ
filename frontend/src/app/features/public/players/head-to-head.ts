import { HttpErrorResponse, httpResource } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  RESPONSE_INIT,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { toFriendlyError } from '../../../core/api/api-error';
import type { Page, PublicPlayer } from '../../../core/api/api.types';
import { SeoService } from '../../../core/seo/seo.service';
import { Alert } from '../../../shared/alert/alert';
import { Icon } from '../../../shared/icon/icon';
import { Pagination } from '../../../shared/pagination/pagination';
import { PlayerAvatar } from '../../../shared/player-avatar/player-avatar';
import { formatDecimal } from '../../matches/match-format';
import { PLAYERS_URL, filtersToParams } from '../../players/players-api';
import {
  type HeadToHead,
  type HistoryItem,
  type StatLine,
  headToHeadUrl,
  playerMatchesUrl,
  positiveInt,
} from '../../stats/stats-api';
import { MatchHistoryList } from '../../stats/ui/match-history-list';

interface Row {
  label: string;
  a: string;
  b: string;
  /** Qué lado es mejor (para resaltarlo); null = igual o no aplica. */
  better: 'a' | 'b' | null;
}

/**
 * Cara a cara (SSR): /jugadores/:id/comparar?con=:otro.
 * Sin rival elegido muestra un buscador (?q=) que también funciona sin JavaScript.
 */
@Component({
  selector: 'app-head-to-head',
  imports: [RouterLink, Alert, Icon, Pagination, PlayerAvatar, MatchHistoryList],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './head-to-head.html',
  styleUrl: './head-to-head.scss',
})
export class HeadToHeadPage {
  private readonly router = inject(Router);
  private readonly seo = inject(SeoService);
  private readonly responseInit = inject(RESPONSE_INIT, { optional: true });

  readonly id = input.required<string>();
  readonly con = input<string>();
  readonly q = input<string>();
  readonly pagina = input<string>();

  protected readonly playerId = computed(() => positiveInt(this.id()));
  protected readonly opponentId = computed(() => {
    const other = positiveInt(this.con());
    return other && other !== this.playerId() ? other : null;
  });
  private readonly page = computed(() => positiveInt(this.pagina()) ?? 1);

  private readonly playerResource = httpResource<PublicPlayer>(() => {
    const id = this.playerId();
    return id ? `${PLAYERS_URL}/${id}` : undefined;
  });
  protected readonly player = computed(() => (this.playerResource.hasValue() ? this.playerResource.value() : undefined));
  protected readonly notFound = computed(() => {
    const e = this.playerResource.error();
    return this.playerId() === null || (e instanceof HttpErrorResponse && e.status === 404);
  });

  // ── Cara a cara ──
  private readonly h2hResource = httpResource<HeadToHead>(() => {
    const [a, b] = [this.playerId(), this.opponentId()];
    return a && b ? headToHeadUrl(a, b) : undefined;
  });
  protected readonly h2h = computed(() => (this.h2hResource.hasValue() ? this.h2hResource.value() : undefined));
  protected readonly h2hError = computed(() => (this.h2hResource.error() ? toFriendlyError(this.h2hResource.error()) : null));

  private readonly matchesResource = httpResource<Page<HistoryItem>>(() => {
    const [a, b] = [this.playerId(), this.opponentId()];
    if (!a || !b) return undefined;
    const params: Record<string, number> = { opponentId: b, limit: 10 };
    if (this.page() > 1) params['page'] = this.page();
    return { url: playerMatchesUrl(a), params };
  });
  protected readonly matches = computed(() => (this.matchesResource.hasValue() ? this.matchesResource.value() : undefined));

  // ── Buscador de rival ──
  protected readonly searchText = linkedSignal(() => this.q() ?? '');
  private readonly searchResource = httpResource<Page<PublicPlayer>>(() =>
    this.opponentId() ? undefined : { url: PLAYERS_URL, params: filtersToParams({ search: this.q(), limit: 12 }) },
  );
  protected readonly candidates = computed(() => {
    const list = this.searchResource.hasValue() ? this.searchResource.value().items : [];
    return list.filter((p) => p.id !== this.playerId());
  });

  protected readonly rows = computed<Row[]>(() => {
    const d = this.h2h();
    if (!d) return [];
    const a = d.a.stats;
    const b = d.b.stats;
    const cmp = (x: number, y: number, higherIsBetter = true): Row['better'] =>
      x === y ? null : x > y === higherIsBetter ? 'a' : 'b';
    const avg = (s: StatLine) => (s.innings ? formatDecimal(s.average) : '–');
    return [
      { label: 'Victorias', a: String(a.won), b: String(b.won), better: cmp(a.won, b.won) },
      { label: 'Promedio', a: avg(a), b: avg(b), better: a.innings && b.innings ? cmp(a.average, b.average) : null },
      { label: 'Mayor serie', a: String(a.highRun), b: String(b.highRun), better: cmp(a.highRun, b.highRun) },
      { label: 'Carambolas', a: String(a.caroms), b: String(b.caroms), better: cmp(a.caroms, b.caroms) },
      { label: 'Entradas', a: String(a.innings), b: String(b.innings), better: null },
      { label: 'Con números', a: String(a.playedWithStats), b: String(b.playedWithStats), better: null },
    ];
  });

  private typingTimer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.typingTimer));
    effect(() => {
      const p = this.player();
      const d = this.h2h();
      if (d) {
        this.seo.set({
          title: `${d.a.player.name} vs ${d.b.player.name} — cara a cara`,
          description: `${d.a.player.name} y ${d.b.player.name}: ${d.played} partidas entre ellos (${d.a.stats.won}-${d.draws}-${d.b.stats.won}), promedios y mayores series.`,
        });
      } else if (p) {
        this.seo.set({ title: `Comparar a ${p.name}`, description: `Cara a cara de ${p.name} contra otro jugador de billar a tres bandas.` });
      } else if (this.notFound()) {
        if (this.responseInit) this.responseInit.status = 404;
        this.seo.set({ title: 'Jugador no encontrado', noIndex: true });
      }
    });
  }

  protected onSearch(event: Event) {
    event.preventDefault(); // con JavaScript se busca sin recargar
    clearTimeout(this.typingTimer);
    this.search();
  }

  /** Mientras escribe: busca tras una pausa. */
  protected onType(event: Event) {
    this.searchText.set((event.target as HTMLInputElement).value);
    clearTimeout(this.typingTimer);
    this.typingTimer = setTimeout(() => this.search(), 350);
  }

  private search() {
    void this.router.navigate([], { queryParams: { q: this.searchText().trim() || null }, queryParamsHandling: 'merge', replaceUrl: true });
  }
}
