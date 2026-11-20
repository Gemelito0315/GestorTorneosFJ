import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { toFriendlyError } from '../../../core/api/api-error';
import type { AdminTournamentDetail, TournamentShift } from '../../../core/api/api.types';
import { ToastService } from '../../../core/ui/toast.service';
import { Alert } from '../../../shared/alert/alert';
import { Icon } from '../../../shared/icon/icon';
import { Modal } from '../../../shared/modal/modal';
import { formatShiftTitle } from '../../matches/match-format';
import { TournamentsApi } from '../../tournaments/tournaments-api';

/**
 * Turnos en Inscripciones (ADMIN): cuántos inscritos tiene cada turno, sus grupos y "Sortear grupos".
 * Si hay más grupos que mesas, el aviso del turno queda a la vista (y llega también al sortear).
 */
@Component({
  selector: 'app-shift-draw-panel',
  imports: [Alert, Icon, Modal],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="panel" aria-labelledby="shifts-title">
      <h2 id="shifts-title">Turnos</h2>
      @if (!tournament().hasFixture) {
        <app-alert kind="info">Para sortear los grupos, el super admin primero debe generar el fixture (crea las fases del torneo).</app-alert>
      }
      @if (tournament().shiftStatus?.unassigned; as n) {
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
            @if (s.tableWarning) {
              <p class="warn" role="note"><app-icon name="alert" [size]="16" /> <span>{{ s.tableWarning }}</span></p>
            }
            @if (canDraw()) {
              <button type="button" class="btn btn--sm" [class]="s.groupsDrawnAt ? 'btn btn--sm btn--secondary' : 'btn btn--sm btn--primary'"
                      [disabled]="busy() || s.playerCount < 2" (click)="ask(s)">
                <app-icon name="refresh" [size]="14" /> {{ s.groupsDrawnAt ? 'Volver a sortear' : 'Sortear grupos' }}
              </button>
            }
          </article>
        }
      </div>
    </section>

    <app-modal [open]="!!drawing()" (closed)="drawing.set(null)" [title]="drawing()?.groupsDrawnAt ? '¿Volver a sortear el turno?' : '¿Sortear los grupos del turno?'">
      @if (drawing(); as s) {
        <p><strong>{{ title(s.startsAt) }}</strong> · {{ s.playerCount }} inscritos.</p>
        <p class="text-muted">
          Se arman los grupos con los inscritos del turno (respetando la siembra), se numeran a continuación de los turnos
          anteriores y cada grupo recibe una mesa. Las partidas toman la hora del turno.
        </p>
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
    h2 { font-size: var(--fs-xl); }
    .cards { display: grid; gap: var(--space-3); grid-template-columns: repeat(auto-fill, minmax(min(100%, 280px), 1fr)); }
    .shift { display: flex; flex-direction: column; gap: var(--space-2); padding: var(--space-3) var(--space-4); border-radius: var(--radius-md);
      header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--space-2); }
      h3 { margin: 0; font-size: var(--fs-base); }
      p { margin: 0; font-size: var(--fs-sm); }
      .btn { align-self: flex-start; } }
    .warn { display: flex; gap: var(--space-2); align-items: flex-start; padding: var(--space-2) var(--space-3); border-radius: var(--radius-sm);
      background: var(--color-warning-bg); color: var(--color-warning); font-weight: var(--fw-medium); }
    .keep { display: flex; gap: var(--space-2); align-items: flex-start; margin: var(--space-3) 0; font-size: var(--fs-sm); }
  `,
})
export class ShiftDrawPanel {
  private readonly api = inject(TournamentsApi);
  private readonly toast = inject(ToastService);

  readonly tournament = input.required<AdminTournamentDetail>();
  readonly changed = output<void>();

  protected readonly shifts = computed(() => this.tournament().shifts ?? []);
  protected readonly canDraw = computed(() => this.tournament().allowedActions.drawShift);
  protected readonly title = formatShiftTitle;

  protected readonly drawing = signal<TournamentShift | null>(null);
  protected readonly keepCount = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);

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
