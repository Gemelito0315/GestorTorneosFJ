import { httpResource } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { toFriendlyError } from '../../../core/api/api-error';
import type { Page, TournamentStatus, TournamentSummary } from '../../../core/api/api.types';
import { ToastService } from '../../../core/ui/toast.service';
import { Alert } from '../../../shared/alert/alert';
import { Icon } from '../../../shared/icon/icon';
import { Modal } from '../../../shared/modal/modal';
import { Pagination } from '../../../shared/pagination/pagination';
import { STATUS_BADGE, STATUS_LABELS, formatDateRange } from '../../tournaments/tournament-labels';
import { ADMIN_TOURNAMENTS_URL, TournamentsApi } from '../../tournaments/tournaments-api';

/**
 * Listado de torneos del panel (todos los estados, incluidos borradores).
 * Lo usan el SUPER_ADMIN (gestión) y el ADMIN (inscripciones): `mode` decide el enlace.
 */
@Component({
  selector: 'app-panel-tournaments',
  imports: [RouterLink, Alert, Icon, Modal, Pagination],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header class="page-head">
      <div>
        <h1 class="page-title">{{ titles[mode()].title }}</h1>
        <p class="page-subtitle">{{ titles[mode()].subtitle }}</p>
      </div>
      @if (mode() === 'manage') {
        <a class="btn btn--primary" routerLink="/super-admin/torneos/nuevo"><app-icon name="plus" [size]="18" /> Nuevo torneo</a>
      }
    </header>

    <div class="toolbar">
      <div class="segmented" role="group" aria-label="Filtrar por estado">
        @for (f of filters; track f.label) {
          <button type="button" class="segmented__btn" [class.is-active]="status() === f.status" [attr.aria-pressed]="status() === f.status"
                  (click)="status.set(f.status); page.set(1)">{{ f.label }}</button>
        }
      </div>
    </div>

    @if (error(); as err) {
      <app-alert kind="error">{{ err.message }}</app-alert>
    } @else if (result(); as r) {
      @if (r.items.length === 0) {
        <div class="empty card">
          <app-icon name="trophy" [size]="32" />
          <p>No hay torneos{{ status() ? ' en este estado' : '' }}.</p>
        </div>
      } @else {
        <div class="table-wrap">
          <table class="table">
            <caption class="visually-hidden">Torneos</caption>
            <thead>
              <tr><th scope="col">Torneo</th><th scope="col">Estado</th><th scope="col">Fechas</th><th scope="col">Jugadores</th><th scope="col"><span class="visually-hidden">Acciones</span></th></tr>
            </thead>
            <tbody>
              @for (t of r.items; track t.id) {
                <tr>
                  <td><strong>{{ t.name }}</strong><br /><span class="text-muted fmt">{{ t.formatSummary }}</span></td>
                  <td data-label="Estado"><span class="badge" [class]="'badge ' + statusBadge[t.status]">{{ statusLabels[t.status] }}</span></td>
                  <td data-label="Fechas" class="numeric">{{ dateRange(t.startDate, t.endDate) }}</td>
                  <td data-label="Jugadores" class="numeric">{{ t.playerCount }}</td>
                  <td class="actions-cell">
                    @if (mode() === 'manage') {
                      <a class="btn btn--secondary btn--sm" [routerLink]="['/super-admin/torneos', t.id]">Gestionar</a>
                    }
                    @if (mode() === 'matches') {
                      <a class="btn btn--primary btn--sm" [routerLink]="['/admin/torneos', t.id, 'partidas']">
                        <app-icon name="bar-chart" [size]="16" /> Partidas
                      </a>
                    } @else {
                      <a class="btn btn--ghost btn--sm" [routerLink]="['/admin/torneos', t.id, 'inscripciones']">
                        <app-icon name="users" [size]="16" /> Inscripciones
                      </a>
                      @if (t.hasFixture) {
                        <a class="btn btn--ghost btn--sm" [routerLink]="['/admin/torneos', t.id, 'partidas']">
                          <app-icon name="bar-chart" [size]="16" /> Partidas
                        </a>
                      }
                    }
                    @if (mode() === 'manage') {
                      <button type="button" class="btn btn--ghost btn--sm danger-text" (click)="deleting.set(t)" [attr.aria-label]="'Eliminar torneo ' + t.name">
                        <app-icon name="trash" [size]="16" /> Eliminar
                      </button>
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        <app-pagination [page]="r.page" [totalPages]="r.totalPages" [total]="r.total" [itemLabel]="['torneo', 'torneos']" (pageChange)="page.set($event)" />
      }
    } @else {
      <p class="text-muted" role="status">Cargando torneos…</p>
    }

    <app-modal [open]="!!deleting()" (closed)="deleting.set(null)" title="¿Eliminar torneo por completo?">
      @if (deleting(); as t) {
        <p>
          Se eliminará definitivamente <strong>{{ t.name }}</strong> ({{ statusLabels[t.status].toLowerCase() }}, {{ t.playerCount }} inscritos),
          junto con todas sus inscripciones, fases, grupos, partidas, sets, fotos e historial.
          Los jugadores conservarán su ficha personal, pero su historial en este torneo desaparecerá.
          <strong>Esta acción no se puede deshacer.</strong>
        </p>
      }
      <div modal-actions>
        <button type="button" class="btn btn--ghost" [disabled]="busy()" (click)="deleting.set(null)">Cancelar</button>
        <button type="button" class="btn btn--danger" [disabled]="busy()" (click)="confirmDelete()">
          {{ busy() ? 'Eliminando…' : 'Eliminar definitivamente' }}
        </button>
      </div>
    </app-modal>
  `,
  styles: `.fmt { font-size: var(--fs-xs); } .actions-cell { white-space: nowrap; } .danger-text { color: var(--color-danger); }`,
})
export class PanelTournaments {
  private readonly api = inject(TournamentsApi);
  private readonly toast = inject(ToastService);

  /** 'manage' = SUPER_ADMIN; 'enroll' = inscripciones; 'matches' = partidas y resultados. Viene de data de la ruta. */
  readonly mode = input<'manage' | 'enroll' | 'matches'>('enroll');

  protected readonly titles = {
    manage: { title: 'Torneos', subtitle: 'Crea torneos, define su formato, genera el fixture y controla su estado.' },
    enroll: { title: 'Inscripciones', subtitle: 'Inscribe jugadores (con siembra y hándicap) en los torneos en borrador.' },
    matches: { title: 'Partidas y resultados', subtitle: 'Programa partidas, ponlas en juego y carga los resultados de los torneos en curso.' },
  };

  protected readonly filters: { label: string; status: TournamentStatus | null }[] = [
    { label: 'Todos', status: null },
    { label: 'Borrador', status: 'BORRADOR' },
    { label: 'Próximos', status: 'PROGRAMADO' },
    { label: 'En curso', status: 'EN_CURSO' },
    { label: 'Finalizados', status: 'FINALIZADO' },
  ];
  /** En "partidas" arranca mostrando los torneos en curso. */
  protected readonly status = linkedSignal<TournamentStatus | null>(() => (this.mode() === 'matches' ? 'EN_CURSO' : null));
  protected readonly page = signal(1);
  protected readonly deleting = signal<TournamentSummary | null>(null);
  protected readonly busy = signal(false);
  protected readonly statusLabels = { ...STATUS_LABELS, PROGRAMADO: 'Programado' };
  protected readonly statusBadge = STATUS_BADGE;
  protected readonly dateRange = formatDateRange;

  private readonly resource = httpResource<Page<TournamentSummary>>(() => ({
    url: ADMIN_TOURNAMENTS_URL,
    params: { ...(this.status() ? { status: this.status()! } : {}), page: this.page(), limit: 20 },
  }));
  protected readonly result = computed(() => (this.resource.hasValue() ? this.resource.value() : undefined));
  protected readonly error = computed(() => (this.resource.error() ? toFriendlyError(this.resource.error()) : null));

  protected async confirmDelete() {
    const t = this.deleting();
    if (!t) return;
    this.busy.set(true);
    try {
      await this.api.remove(t.id);
      this.toast.success(`Torneo "${t.name}" eliminado por completo.`);
      this.deleting.set(null);
      this.resource.reload();
    } catch (err) {
      this.toast.error(toFriendlyError(err).message);
    } finally {
      this.busy.set(false);
    }
  }
}
