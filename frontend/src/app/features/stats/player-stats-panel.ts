import { httpResource } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal } from '@angular/core';
import { Router } from '@angular/router';
import { toFriendlyError } from '../../core/api/api-error';
import type { Page } from '../../core/api/api.types';
import { Alert } from '../../shared/alert/alert';
import { Icon } from '../../shared/icon/icon';
import { Pagination } from '../../shared/pagination/pagination';
import {
  type HistoryItem,
  type PlayerStats,
  playerMatchesUrl,
  playerStatsUrl,
  positiveInt,
} from './stats-api';
import { AverageChart } from './ui/average-chart';
import { MatchHistoryList } from './ui/match-history-list';
import { StatTiles } from './ui/stat-tiles';
import { TournamentResults } from './ui/tournament-results';

const HISTORY_SIZE = 10;

/**
 * Estadísticas completas de un jugador: tarjetas, mejores marcas, evolución del promedio,
 * torneos jugados e historial (filtro por torneo + paginación).
 *
 * mode = 'url'   → filtro y página viven en la URL (?torneo=&pagina=): perfil público con SSR;
 *                  el formulario funciona sin JavaScript y la paginación son enlaces reales.
 * mode = 'local' → se manejan con signals (panel /mi-perfil, sin SEO).
 */
@Component({
  selector: 'app-player-stats-panel',
  imports: [Alert, Icon, Pagination, AverageChart, MatchHistoryList, StatTiles, TournamentResults],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (stats(); as s) {
      @if (s.overall.played === 0 && s.tournaments.length === 0) {
        <section class="empty card">
          <app-icon name="bar-chart" [size]="32" />
          <p>Todavía no tiene partidas jugadas. Sus estadísticas aparecerán aquí.</p>
        </section>
      } @else {
        <section class="block" aria-labelledby="h-stats">
          <h2 id="h-stats" class="block__title"><app-icon name="bar-chart" [size]="20" /> Estadísticas</h2>
          <app-stat-tiles [stats]="s.overall" [titles]="s.titles" [bestMatch]="s.bestMatch" [highRunMatch]="s.highRunMatch" />
          <p class="note text-muted">
            Promedio = carambolas reales ÷ entradas. No cuentan W.O., retiros, la ventaja del hándicap ni los tiros de desempate.
          </p>
        </section>

        @if (s.averageByTournament.length) {
          <section class="block card" aria-labelledby="h-chart">
            <h2 id="h-chart" class="block__title">Promedio por torneo</h2>
            <app-average-chart [data]="s.averageByTournament" />
          </section>
        }

        <section class="block" aria-labelledby="h-tournaments">
          <h2 id="h-tournaments" class="block__title"><app-icon name="trophy" [size]="20" /> Torneos</h2>
          <app-tournament-results [tournaments]="s.tournaments" />
        </section>

        <section class="block" aria-labelledby="h-history" id="historial">
          <div class="block__head">
            <h2 id="h-history" class="block__title"><app-icon name="list" [size]="20" /> Historial de partidas</h2>
            @if (playedTournaments().length > 1) {
              <form class="filter" method="get" (submit)="onSubmit($event)">
                <label>
                  <span class="visually-hidden">Filtrar por torneo</span>
                  <select class="form-control" name="torneo" (change)="onTournament($event)">
                    <option value="" [selected]="!tournamentFilter()">Todos los torneos</option>
                    @for (t of playedTournaments(); track t.id) {
                      <option [value]="t.id" [selected]="t.id === tournamentFilter()">{{ t.name }}</option>
                    }
                  </select>
                </label>
                <button type="submit" class="btn btn--secondary btn--sm">Filtrar</button>
              </form>
            }
          </div>

          @if (historyError(); as err) {
            <app-alert kind="error">{{ err.message }}</app-alert>
          } @else if (history(); as h) {
            @if (h.items.length) {
              <app-match-history-list [items]="h.items" [showTournament]="!tournamentFilter()" [class.is-loading]="historyResource.isLoading()" />
              @if (mode() === 'url') {
                <app-pagination [page]="h.page" [totalPages]="h.totalPages" queryParam="pagina" />
              } @else {
                <app-pagination [page]="h.page" [totalPages]="h.totalPages" (pageChange)="page.set($event)" />
              }
            } @else {
              <p class="text-muted">No hay partidas terminadas{{ tournamentFilter() ? ' en este torneo' : '' }}.</p>
            }
          } @else {
            <p class="text-muted" role="status">Cargando historial…</p>
          }
        </section>
      }
    } @else if (statsError(); as err) {
      <app-alert kind="error">{{ err.message }}</app-alert>
    } @else {
      <p class="text-muted" role="status">Cargando estadísticas…</p>
    }
  `,
  styles: `
    :host { display: flex; flex-direction: column; gap: var(--space-6); }
    .block__title {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      margin: 0 0 var(--space-3);
      font-size: var(--fs-xl);
    }
    .block__head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-2) var(--space-3);
      margin-bottom: var(--space-3);
      .block__title { margin: 0; }
    }
    .card.block { padding: var(--space-4); border-radius: var(--radius-lg); }
    .filter { display: flex; gap: var(--space-2); max-width: 100%; select { max-width: 100%; } }
    .note { margin: var(--space-2) 0 0; font-size: var(--fs-xs); }
    .is-loading { opacity: 0.6; }
  `,
})
export class PlayerStatsPanel {
  private readonly router = inject(Router);

  readonly playerId = input.required<number>();
  /** Query params (?torneo=&pagina=) en modo 'url'; valores iniciales en modo 'local'. */
  readonly torneo = input<string>();
  readonly pagina = input<string>();
  readonly mode = input<'url' | 'local'>('url');

  /** En modo 'url' siguen a la URL; en 'local' se cambian aquí. */
  protected readonly tournamentFilter = linkedSignal(() => positiveInt(this.torneo()));
  protected readonly page = linkedSignal(() => positiveInt(this.pagina()) ?? 1);

  private readonly statsResource = httpResource<PlayerStats>(() => playerStatsUrl(this.playerId()));
  protected readonly stats = computed(() => (this.statsResource.hasValue() ? this.statsResource.value() : undefined));
  protected readonly statsError = computed(() => (this.statsResource.error() ? toFriendlyError(this.statsResource.error()) : null));

  protected readonly historyResource = httpResource<Page<HistoryItem>>(() => {
    const params: Record<string, number> = { limit: HISTORY_SIZE };
    const t = this.tournamentFilter();
    if (t) params['tournamentId'] = t;
    if (this.page() > 1) params['page'] = this.page();
    return { url: playerMatchesUrl(this.playerId()), params };
  });
  /** Mantiene la página anterior visible mientras carga la siguiente. */
  protected readonly history = linkedSignal<Page<HistoryItem> | undefined, Page<HistoryItem> | undefined>({
    source: () => (this.historyResource.hasValue() ? this.historyResource.value() : undefined),
    computation: (value, previous) => value ?? previous?.value,
  });
  protected readonly historyError = computed(() =>
    this.historyResource.error() ? toFriendlyError(this.historyResource.error()) : null,
  );

  /** Torneos con al menos una partida terminada (para el filtro). */
  protected readonly playedTournaments = computed(() => (this.stats()?.tournaments ?? []).filter((t) => t.stats.played > 0));

  protected onSubmit(event: Event) {
    event.preventDefault();
    this.applyTournament(positiveInt(String(new FormData(event.target as HTMLFormElement).get('torneo') ?? '')));
  }

  protected onTournament(event: Event) {
    this.applyTournament(positiveInt((event.target as HTMLSelectElement).value));
  }

  private applyTournament(value: number | null) {
    if (this.mode() === 'url') {
      void this.router.navigate([], {
        queryParams: { torneo: value, pagina: null },
        queryParamsHandling: 'merge',
        fragment: 'historial',
      });
    } else {
      this.tournamentFilter.set(value);
      this.page.set(1);
    }
  }
}
