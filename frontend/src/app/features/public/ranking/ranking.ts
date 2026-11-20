import { httpResource } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, effect, inject, input, linkedSignal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { toFriendlyError } from '../../../core/api/api-error';
import type { City, Page, TournamentSummary } from '../../../core/api/api.types';
import { SeoService } from '../../../core/seo/seo.service';
import { Alert } from '../../../shared/alert/alert';
import { Icon } from '../../../shared/icon/icon';
import { Pagination } from '../../../shared/pagination/pagination';
import { PlayerAvatar } from '../../../shared/player-avatar/player-avatar';
import { CATEGORY_LABELS, PLAYER_CATEGORIES, isPlayerCategory } from '../../../shared/player-category/player-category';
import { formatDecimal } from '../../matches/match-format';
import { PLAYERS_URL } from '../../players/players-api';
import { RANKING_URL, type RankingPage, type RankingType, positiveInt } from '../../stats/stats-api';
import { TOURNAMENTS_URL } from '../../tournaments/tournaments-api';

/** Pestañas: valor en la URL → tipo de la API. */
const TABS: { key: string; type: RankingType; label: string; title: string }[] = [
  { key: 'promedio', type: 'PROMEDIO', label: 'Promedio general', title: 'Mejores promedios generales' },
  { key: 'particular', type: 'PARTICULAR', label: 'Promedio particular', title: 'Mejores promedios en una partida' },
  { key: 'serie', type: 'SERIE', label: 'Mayor serie', title: 'Mayores series' },
];

/**
 * Ranking público (SSR): /ranking?tipo=promedio|particular|serie&torneo=&ciudad=&categoria=&pagina=
 * La categoría es la ACTUAL de cada jugador (la de su ficha).
 * Las pestañas son enlaces y los filtros un formulario GET: todo funciona sin JavaScript.
 */
@Component({
  selector: 'app-ranking',
  imports: [RouterLink, Alert, Icon, Pagination, PlayerAvatar],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './ranking.html',
  styleUrl: './ranking.scss',
})
export class RankingPageComponent {
  private readonly router = inject(Router);
  private readonly seo = inject(SeoService);

  readonly tipo = input<string>();
  readonly torneo = input<string>();
  readonly ciudad = input<string>();
  readonly categoria = input<string>();
  readonly pagina = input<string>();

  protected readonly categories = PLAYER_CATEGORIES;
  protected readonly categoryLabels = CATEGORY_LABELS;
  protected readonly category = computed(() => {
    const value = this.categoria()?.toUpperCase();
    return isPlayerCategory(value) ? value : null;
  });

  protected readonly tabs = TABS;
  protected readonly tab = computed(() => TABS.find((t) => t.key === this.tipo()) ?? TABS[0]);
  protected readonly tournamentId = computed(() => positiveInt(this.torneo()));
  private readonly page = computed(() => positiveInt(this.pagina()) ?? 1);

  private readonly rankingResource = httpResource<RankingPage>(() => {
    const params: Record<string, string | number> = { type: this.tab().type };
    const t = this.tournamentId();
    if (t) params['tournamentId'] = t;
    if (this.ciudad()) params['city'] = this.ciudad()!;
    const category = this.category();
    if (category) params['category'] = category;
    if (this.page() > 1) params['page'] = this.page();
    return { url: RANKING_URL, params };
  });
  protected readonly ranking = linkedSignal<RankingPage | undefined, RankingPage | undefined>({
    source: () => (this.rankingResource.hasValue() ? this.rankingResource.value() : undefined),
    computation: (value, previous) => value ?? previous?.value,
  });
  protected readonly loading = computed(() => this.rankingResource.isLoading());
  protected readonly error = computed(() => (this.rankingResource.error() ? toFriendlyError(this.rankingResource.error()) : null));

  private readonly citiesResource = httpResource<City[]>(() => `${PLAYERS_URL}/cities`);
  protected readonly cities = computed(() => (this.citiesResource.hasValue() ? this.citiesResource.value() : []));
  private readonly tournamentsResource = httpResource<Page<TournamentSummary>>(() => ({ url: TOURNAMENTS_URL, params: { limit: 50 } }));
  protected readonly tournaments = computed(() =>
    (this.tournamentsResource.hasValue() ? this.tournamentsResource.value().items : []).filter((t) => t.status !== 'PROGRAMADO'),
  );
  protected readonly tournamentName = computed(() => this.tournaments().find((t) => t.id === this.tournamentId())?.name ?? null);

  protected readonly fmt = formatDecimal;

  constructor() {
    effect(() => {
      const category = this.category();
      const scope = [this.tournamentName(), this.ciudad(), category ? CATEGORY_LABELS[category] : null].filter(Boolean).join(' · ');
      this.seo.set({
        title: scope ? `Ranking: ${this.tab().title} · ${scope}` : `Ranking: ${this.tab().title}`,
        description: `${this.tab().title} de billar a tres bandas${this.ciudad() ? ` en ${this.ciudad()}` : ''}. Promedio general, mejor promedio en una partida y mayor serie.`,
      });
    });
  }

  protected onSubmit(event: Event) {
    event.preventDefault();
    const data = new FormData(event.target as HTMLFormElement);
    void this.router.navigate([], {
      queryParams: {
        torneo: data.get('torneo') || null,
        ciudad: data.get('ciudad') || null,
        categoria: data.get('categoria') || null,
        pagina: null,
      },
      queryParamsHandling: 'merge',
    });
  }

  protected onFilter(event: Event) {
    const el = event.target as HTMLSelectElement;
    void this.router.navigate([], {
      queryParams: { [el.name]: el.value || null, pagina: null },
      queryParamsHandling: 'merge',
    });
  }
}
