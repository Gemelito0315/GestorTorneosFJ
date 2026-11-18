import { httpResource } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, effect, inject, input, linkedSignal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { toFriendlyError } from '../../../core/api/api-error';
import type { Page, TournamentSummary } from '../../../core/api/api.types';
import { SeoService } from '../../../core/seo/seo.service';
import { Alert } from '../../../shared/alert/alert';
import { Icon } from '../../../shared/icon/icon';
import { Pagination } from '../../../shared/pagination/pagination';
import { STATUS_BADGE, STATUS_LABELS, formatDateRange } from '../../tournaments/tournament-labels';
import { TOURNAMENTS_URL } from '../../tournaments/tournaments-api';

/** Filtro de la URL (?estado=) → estado de la API. */
const FILTERS = [
  { id: '', label: 'Todos', status: null },
  { id: 'en-curso', label: 'En curso', status: 'EN_CURSO' },
  { id: 'proximos', label: 'Próximos', status: 'PROGRAMADO' },
  { id: 'finalizados', label: 'Finalizados', status: 'FINALIZADO' },
] as const;

/** Listado público de torneos (SSR). El filtro vive en la URL: /torneos?estado=proximos */
@Component({
  selector: 'app-tournaments-list',
  imports: [RouterLink, Alert, Icon, Pagination],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="container">
      <h1 class="page-title">Torneos</h1>
      <p class="page-subtitle">Torneos de billar a tres bandas: en curso, próximos y finalizados.</p>

      <nav class="segmented filters" aria-label="Filtrar por estado">
        @for (f of filters; track f.id) {
          <a
            class="segmented__btn"
            [class.is-active]="activeFilter().id === f.id"
            [attr.aria-current]="activeFilter().id === f.id ? 'page' : null"
            [routerLink]="[]"
            [queryParams]="{ estado: f.id || null, pagina: null }"
            queryParamsHandling="merge"
          >{{ f.label }}</a>
        }
      </nav>

      @if (error(); as err) {
        <app-alert kind="error">{{ err.message }}</app-alert>
      } @else if (result(); as page) {
        @if (page.items.length === 0) {
          <div class="empty card">
            <app-icon name="trophy" [size]="32" />
            <p>No hay torneos {{ activeFilter().id ? activeFilter().label.toLowerCase() : 'publicados' }} por ahora.</p>
          </div>
        } @else {
          <ul class="list" [class.is-loading]="tournaments.isLoading()">
            @for (t of page.items; track t.id) {
              <li>
                <a class="tcard card" [routerLink]="['/torneos', t.id]">
                  @if (t.coverPhotoUrl) {
                    <div class="tcard__cover">
                      <img [src]="t.coverPhotoUrl" [alt]="t.name" loading="lazy" />
                    </div>
                  }
                  <span class="tcard__top">
                    <span class="badge" [class]="'badge ' + statusBadge[t.status]">{{ statusLabels[t.status] }}</span>
                    <span class="tcard__date numeric"><app-icon name="calendar" [size]="14" /> {{ dateRange(t.startDate, t.endDate) }}</span>
                  </span>
                  <strong class="tcard__name">{{ t.name }}</strong>
                  <span class="tcard__meta text-muted">
                    @if (t.venue) { <app-icon name="map-pin" [size]="14" /> {{ t.venue }} · }
                    {{ t.playerCount }} jugadores
                  </span>
                  <span class="tcard__format">{{ t.formatSummary }}</span>
                </a>
              </li>
            }
          </ul>
          <app-pagination [page]="page.page" [totalPages]="page.totalPages" queryParam="pagina" />
        }
      } @else {
        <p class="text-muted" role="status">Cargando torneos…</p>
      }
    </div>
  `,
  styles: `
    .filters { margin-bottom: var(--space-4); }
    a.segmented__btn { display: inline-flex; align-items: center; text-decoration: none; }
    .list {
      display: grid;
      gap: var(--space-3);
      margin: 0;
      padding: 0;
      list-style: none;
    }
    @media (min-width: 768px) { .list { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
    .tcard {
      display: flex;
      flex-direction: column;
      gap: var(--space-2);
      height: 100%;
      color: var(--color-ink);
      text-decoration: none;
      transition: transform var(--transition-fast), box-shadow var(--transition-fast);
      overflow: hidden;
    }
    .tcard:hover { transform: translateY(-2px); box-shadow: var(--shadow-lg); }
    .tcard__cover {
      width: calc(100% + var(--space-4) * 2);
      margin: calc(var(--space-4) * -1) calc(var(--space-4) * -1) var(--space-2);
      height: 150px;
      overflow: hidden;
      background: var(--color-surface-alt);
      img {
        width: 100%;
        height: 100%;
        object-fit: cover;
        transition: transform var(--transition-fast);
      }
    }
    .tcard:hover .tcard__cover img { transform: scale(1.04); }
    .tcard__top { display: flex; flex-wrap: wrap; justify-content: space-between; gap: var(--space-2); }
    .tcard__date, .tcard__meta { display: inline-flex; align-items: center; gap: var(--space-1); font-size: var(--fs-sm); }
    .tcard__name { font: var(--fw-bold) var(--fs-xl) / 1.2 var(--font-heading); }
    .tcard__format { font-size: var(--fs-sm); color: var(--color-ink-soft); }
    .is-loading { opacity: 0.6; }
  `,
})
export class TournamentsList {
  private readonly seo = inject(SeoService);

  readonly estado = input<string>();
  readonly pagina = input<string>();

  protected readonly filters = FILTERS;
  protected readonly statusLabels = STATUS_LABELS;
  protected readonly statusBadge = STATUS_BADGE;
  protected readonly dateRange = formatDateRange;
  protected readonly activeFilter = computed(() => FILTERS.find((f) => f.id === (this.estado() ?? '')) ?? FILTERS[0]);
  private readonly page = computed(() => Math.max(1, Number.parseInt(this.pagina() ?? '', 10) || 1));

  protected readonly tournaments = httpResource<Page<TournamentSummary>>(() => {
    const status = this.activeFilter().status;
    return {
      url: TOURNAMENTS_URL,
      params: { ...(status ? { status } : {}), ...(this.page() > 1 ? { page: this.page() } : {}), limit: 12 },
    };
  });
  protected readonly result = linkedSignal<Page<TournamentSummary> | undefined, Page<TournamentSummary> | undefined>({
    source: () => (this.tournaments.hasValue() ? this.tournaments.value() : undefined),
    computation: (value, previous) => value ?? previous?.value,
  });
  protected readonly error = computed(() => (this.tournaments.error() ? toFriendlyError(this.tournaments.error()) : null));

  constructor() {
    effect(() => {
      const f = this.activeFilter();
      this.seo.set({
        title: f.id ? `Torneos ${f.label.toLowerCase()}` : 'Torneos',
        description: 'Torneos de billar a tres bandas: fases, grupos, cuadros y partidas.',
      });
    });
  }
}
