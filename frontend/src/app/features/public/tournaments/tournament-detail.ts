import { HttpErrorResponse, httpResource } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  RESPONSE_INIT,
  computed,
  effect,
  inject,
  input,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { toFriendlyError } from '../../../core/api/api-error';
import type { TournamentDetail } from '../../../core/api/api.types';
import { SeoService } from '../../../core/seo/seo.service';
import { Alert } from '../../../shared/alert/alert';
import { Icon } from '../../../shared/icon/icon';
import { STATUS_BADGE, STATUS_LABELS, formatDateRange } from '../../tournaments/tournament-labels';
import { TOURNAMENTS_URL } from '../../tournaments/tournaments-api';
import { PhaseView } from '../../tournaments/ui/phase-view';

/**
 * Detalle público de un torneo (SSR): datos, formato y una pestaña por fase (?fase=2).
 * Los borradores responden 404 en la API → aquí "Torneo no encontrado" con 404 real.
 */
@Component({
  selector: 'app-tournament-detail',
  imports: [RouterLink, Alert, Icon, PhaseView],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="container">
      <a class="back" routerLink="/torneos"><app-icon name="chevron-left" [size]="16" /> Torneos</a>

      @if (tournament(); as t) {
        <header class="hero card">
          <span class="row">
            <span class="badge" [class]="'badge ' + statusBadge[t.status]">{{ statusLabels[t.status] }}</span>
            <span class="hero__meta"><app-icon name="calendar" [size]="16" /> {{ dateRange(t.startDate, t.endDate) }}</span>
            @if (t.venue) {
              <span class="hero__meta"><app-icon name="map-pin" [size]="16" /> {{ t.venue }}</span>
            }
            <span class="hero__meta"><app-icon name="users" [size]="16" /> {{ t.playerCount }} jugadores</span>
          </span>
          <h1 class="hero__title">{{ t.name }}</h1>
          @if (t.description) {
            <p class="hero__description">{{ t.description }}</p>
          }
          <p class="hero__format"><strong>Formato:</strong> {{ t.formatSummary }}</p>
          <p class="hero__rules text-muted">
            A {{ t.config.rules.distance }} carambolas
            @if (t.config.rules.inningsLimit) { · máx. {{ t.config.rules.inningsLimit }} entradas }
            @if (t.config.rules.handicap) { · con hándicap }
          </p>
        </header>

        @if (t.phases.length === 0) {
          <app-alert kind="info">El fixture de este torneo aún no está disponible.</app-alert>
        } @else {
          <nav class="segmented phase-tabs" aria-label="Fases del torneo">
            @for (p of t.phases; track p.id) {
              <a
                class="segmented__btn"
                [class.is-active]="activePhase()?.id === p.id"
                [attr.aria-current]="activePhase()?.id === p.id ? 'page' : null"
                [routerLink]="[]"
                [queryParams]="{ fase: p.order === 1 ? null : p.order }"
                queryParamsHandling="merge"
                [replaceUrl]="true"
              >{{ p.name }}</a>
            }
          </nav>
          @if (activePhase(); as phase) {
            <app-phase-view [phase]="phase" />
          }
        }
      } @else if (notFound()) {
        <section class="empty card">
          <app-icon name="trophy" [size]="32" />
          <h1 class="nf-title">Torneo no encontrado</h1>
          <p>El torneo no existe o todavía no está publicado.</p>
          <a class="btn btn--primary btn--sm" routerLink="/torneos">Ver torneos</a>
        </section>
      } @else if (otherError(); as err) {
        <app-alert kind="error">{{ err.message }}</app-alert>
      } @else {
        <p class="text-muted" role="status">Cargando torneo…</p>
      }
    </div>
  `,
  styles: `
    .back {
      display: inline-flex;
      align-items: center;
      gap: var(--space-1);
      margin-bottom: var(--space-4);
      font-size: var(--fs-sm);
      font-weight: var(--fw-semibold);
      color: var(--color-ink-soft);
      text-decoration: none;
    }
    .hero { margin-bottom: var(--space-5); border-radius: var(--radius-xl); }
    .hero__meta { display: inline-flex; align-items: center; gap: var(--space-1); font-size: var(--fs-sm); color: var(--color-ink-soft); }
    .hero__title { margin: var(--space-3) 0 var(--space-2); font-size: var(--fs-3xl); }
    .hero__description { color: var(--color-ink-soft); max-width: 70ch; }
    .hero__format { margin-bottom: var(--space-1); }
    .hero__rules { margin: 0; font-size: var(--fs-sm); }
    .phase-tabs { margin-bottom: var(--space-4); }
    a.segmented__btn { display: inline-flex; align-items: center; text-decoration: none; }
    .nf-title { font-size: var(--fs-2xl); margin: 0; }
  `,
})
export class TournamentDetailPage {
  private readonly seo = inject(SeoService);
  private readonly responseInit = inject(RESPONSE_INIT, { optional: true });

  readonly id = input.required<string>();
  /** ?fase=2 → orden de la fase activa */
  readonly fase = input<string>();

  protected readonly statusLabels = STATUS_LABELS;
  protected readonly statusBadge = STATUS_BADGE;
  protected readonly dateRange = formatDateRange;

  private readonly tournamentId = computed(() => {
    const n = Number(this.id());
    return Number.isInteger(n) && n > 0 ? n : null;
  });
  private readonly resource = httpResource<TournamentDetail>(() => {
    const id = this.tournamentId();
    return id ? `${TOURNAMENTS_URL}/${id}` : undefined;
  });

  protected readonly tournament = computed(() => (this.resource.hasValue() ? this.resource.value() : undefined));
  protected readonly activePhase = computed(() => {
    const phases = this.tournament()?.phases ?? [];
    const order = Number(this.fase()) || 1;
    return phases.find((p) => p.order === order) ?? phases[0] ?? null;
  });
  protected readonly notFound = computed(() => {
    const error = this.resource.error();
    return this.tournamentId() === null || (error instanceof HttpErrorResponse && error.status === 404);
  });
  protected readonly otherError = computed(() => {
    const error = this.resource.error();
    return error && !this.notFound() ? toFriendlyError(error) : null;
  });

  constructor() {
    effect(() => {
      const t = this.tournament();
      if (t) {
        this.seo.set({
          title: t.name,
          description: `${STATUS_LABELS[t.status]} · ${formatDateRange(t.startDate, t.endDate)}${t.venue ? ` · ${t.venue}` : ''} · ${t.playerCount} jugadores. ${t.formatSummary}.`,
        });
      } else if (this.notFound()) {
        if (this.responseInit) this.responseInit.status = 404;
        this.seo.set({ title: 'Torneo no encontrado', noIndex: true });
      }
    });
  }
}
