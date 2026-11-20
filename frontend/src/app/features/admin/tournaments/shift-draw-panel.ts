import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { toFriendlyError } from '../../../core/api/api-error';
import type { AdminTournamentDetail, TournamentShift } from '../../../core/api/api.types';
import { ToastService } from '../../../core/ui/toast.service';
import { Alert } from '../../../shared/alert/alert';
import { Icon } from '../../../shared/icon/icon';
import { RouterLink } from '@angular/router';
import { Modal } from '../../../shared/modal/modal';
import { formatShiftTitle } from '../../matches/match-format';
import { TournamentsApi } from '../../tournaments/tournaments-api';

/**
 * Turnos en Inscripciones (ADMIN): cuántos inscritos tiene cada turno, su check-in, sus grupos y
 * "Sortear grupos" (los ausentes no entran). Si hay más grupos que mesas, el aviso del turno queda a la
 * vista (y llega también al sortear). Con `shiftId` muestra solo ese turno (pantalla de check-in).
 */
@Component({
  selector: 'app-shift-draw-panel',
  imports: [Alert, Icon, Modal, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="panel" [class.panel--single]="!!shiftId()" [attr.aria-label]="shiftId() ? 'Sorteo del turno' : null"
             [attr.aria-labelledby]="shiftId() ? null : 'shifts-title'">
      @if (!shiftId()) { <h2 id="shifts-title">Turnos</h2> }
      @if (!tournament().hasFixture) {
        <app-alert kind="info">Para sortear los grupos, el super admin primero debe generar el fixture (crea las fases del torneo).</app-alert>
      }
      @if (!shiftId() && tournament().shiftStatus?.unassigned; as n) {
        <app-alert kind="warning">{{ n }} {{ n === 1 ? 'inscrito no tiene' : 'inscritos no tienen' }} turno: asígnalo en la tabla.</app-alert>
      }
      <div class="cards">
        @for (s of shifts(); track s.id) {
          <article class="shift solid" [attr.aria-label]="title(s.startsAt)">
            <header>
              <h3>{{ title(s.startsAt) }}</h3>
              <span class="badge" [class]="s.groupsDrawnAt ? 'badge badge--success' : 'badge badge--neutral'">
                {{ s.groupsDrawnAt ? groupsText(s) : 'Sin sortear' }}
              </span>
            </header>
            <p class="text-muted">
              {{ s.playerCount }} {{ s.playerCount === 1 ? 'inscrito' : 'inscritos' }} ·
              {{ s.tableCount ? s.tableCount + (s.tableCount === 1 ? ' mesa' : ' mesas') : 'sin mesas' }}
            </p>
            @if (showCheckIn() && s.checkIn; as c) {
              <p class="checkin">
                <span class="badge badge--success">{{ c.present }} {{ c.present === 1 ? 'presente' : 'presentes' }}</span>
                @if (c.absent) { <span class="badge badge--danger">{{ c.absent }} {{ c.absent === 1 ? 'ausente' : 'ausentes' }}</span> }
                @if (c.pending) { <span class="badge badge--neutral">{{ c.pending }} sin confirmar</span> }
                @if (s.checkInClosedAt) { <span class="text-muted">· check-in cerrado</span> }
              </p>
            }
            @if (s.tableWarning) {
              <p class="warn" role="note"><app-icon name="alert" [size]="16" /> <span>{{ s.tableWarning }}</span></p>
            }
            <div class="actions">
              @if (showCheckIn() && !shiftId()) {
                <a class="btn btn--sm btn--secondary" [routerLink]="['/admin/torneos', tournament().id, 'check-in']" [queryParams]="{ turno: s.id }">
                  <app-icon name="check" [size]="14" /> Check-in
                </a>
              }
              @if (canDraw()) {
                <button type="button" class="btn btn--sm" [class]="s.groupsDrawnAt ? 'btn btn--sm btn--secondary' : 'btn btn--sm btn--primary'"
                        [disabled]="busy() || drawable(s) < 2" (click)="ask(s)">
                  <app-icon name="refresh" [size]="14" /> {{ s.groupsDrawnAt ? 'Volver a sortear' : 'Sortear grupos' }}
                </button>
              }
            </div>
          </article>
        }
      </div>
    </section>

    <app-modal [open]="!!drawing()" (closed)="drawing.set(null)" [title]="drawing()?.groupsDrawnAt ? '¿Volver a sortear el turno?' : '¿Sortear los grupos del turno?'">
      @if (drawing(); as s) {
        <p><strong>{{ title(s.startsAt) }}</strong> · entran {{ drawable(s) }} {{ drawable(s) === 1 ? 'jugador' : 'jugadores' }}.</p>
        <p class="text-muted">
          Se arman los grupos con los inscritos del turno (respetando la siembra), se numeran a continuación de los turnos
          anteriores y cada grupo recibe una mesa. Las partidas toman la hora del turno.
        </p>
        @if (s.checkIn?.absent; as n) {
          <p class="text-muted">{{ n }} {{ n === 1 ? 'ausente queda' : 'ausentes quedan' }} fuera del sorteo.</p>
        }
        @if (s.checkIn?.pending; as n) {
          <app-alert kind="warning">
            Hay {{ n }} sin confirmar: entran al sorteo. Si no llegan, márcalos ausentes y sus rivales ganan por W.O.
          </app-alert>
        }
        @if (s.groupsDrawnAt) {
          <app-alert kind="warning">Se borran los grupos actuales del turno y sus partidas (solo se puede si ninguna empezó).</app-alert>
          <label class="keep">
            <input type="checkbox" [checked]="keepCount()" (change)="keepCount.set($any($event.target).checked)" />
            Mantener la cantidad de grupos ({{ s.groupCount }}): no cambia la numeración de los demás turnos.
          </label>
        }
        @if (error(); as e) { <app-alert kind="error">{{ e }}</app-alert> }
      }
      <div modal-actions>
        <button type="button" class="btn btn--ghost" (click)="drawing.set(null)">Cancelar</button>
        <button type="button" class="btn btn--primary" [disabled]="busy()" (click)="draw()">Sortear</button>
      </div>
    </app-modal>
  `,
  styles: `
    .panel { margin-top: var(--space-4); }
    .panel--single { margin-top: 0; }
    .checkin { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-1); }
    .actions { display: flex; flex-wrap: wrap; gap: var(--space-2); }
    h2 { font-size: var(--fs-xl); }
    .cards { display: grid; gap: var(--space-3); grid-template-columns: repeat(auto-fill, minmax(min(100%, 280px), 1fr)); }
    .shift { display: flex; flex-direction: column; gap: var(--space-2); padding: var(--space-3) var(--space-4); border-radius: var(--radius-md);
      header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--space-2); }
      h3 { margin: 0; font-size: var(--fs-base); }
      p { margin: 0; font-size: var(--fs-sm); } }
    .warn { display: flex; gap: var(--space-2); align-items: flex-start; padding: var(--space-2) var(--space-3); border-radius: var(--radius-sm);
      background: var(--color-warning-bg); color: var(--color-warning); font-weight: var(--fw-medium); }
    .keep { display: flex; gap: var(--space-2); align-items: flex-start; margin: var(--space-3) 0; font-size: var(--fs-sm); }
  `,
})
export class ShiftDrawPanel {
  private readonly api = inject(TournamentsApi);
  private readonly toast = inject(ToastService);

  readonly tournament = input.required<AdminTournamentDetail>();
  /** Solo este turno (pantalla de check-in); null = todos. */
  readonly shiftId = input<number | null>(null);
  readonly changed = output<void>();

  protected readonly shifts = computed(() => {
    const all = this.tournament().shifts ?? [];
    const only = this.shiftId();
    return only ? all.filter((s) => s.id === only) : all;
  });
  /** El check-in existe con el torneo programado o en curso. */
  protected readonly showCheckIn = computed(() => this.tournament().allowedActions.checkIn);
  protected readonly canDraw = computed(() => this.tournament().allowedActions.drawShift);
  protected readonly title = formatShiftTitle;

  protected readonly drawing = signal<TournamentShift | null>(null);
  protected readonly keepCount = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);

  /** Los que entran al sorteo: inscritos sin retirar menos los ausentes. */
  protected drawable(s: TournamentShift): number {
    return s.playerCount - (s.checkIn?.absent ?? 0);
  }

  protected groupsText(s: TournamentShift): string {
    if (!s.groupRange) return 'Sorteado';
    const { first, last } = s.groupRange;
    return first === last ? `Grupo ${first}` : `Grupos ${first}–${last}`;
  }

  protected ask(s: TournamentShift) {
    this.error.set(null);
    this.keepCount.set(false);
    this.drawing.set(s);
  }

  protected async draw() {
    const s = this.drawing()!;
    this.busy.set(true);
    this.error.set(null);
    try {
      const result = await this.api.drawShift(this.tournament().id, s.id, !!s.groupsDrawnAt && this.keepCount());
      this.toast.success(`Grupos del turno del ${formatShiftTitle(s.startsAt)} sorteados.`);
      if (result.tableWarning) this.toast.info(result.tableWarning, { durationMs: 10_000 });
      this.drawing.set(null);
      this.changed.emit();
    } catch (err) {
      // GROUP_NUMBERS_LOCKED / SHIFT_STARTED: el backend dice qué turno lo impide y qué hacer
      this.error.set(toFriendlyError(err).message);
    } finally {
      this.busy.set(false);
    }
  }
}
