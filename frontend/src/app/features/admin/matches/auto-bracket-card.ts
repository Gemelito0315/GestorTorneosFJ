import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { toFriendlyError } from '../../../core/api/api-error';
import type { AutoBracketInfo } from '../../../core/api/api.types';
import { ToastService } from '../../../core/ui/toast.service';
import { Icon } from '../../../shared/icon/icon';
import { Modal } from '../../../shared/modal/modal';
import { TournamentsApi } from '../../tournaments/tournaments-api';

/** Nombre de la ronda de un cuadro según cuántos jugadores quedan (igual que el backend). */
function roundName(players: number): string {
  const names: Record<number, string> = { 2: 'Final', 4: 'Semifinal', 8: 'Cuartos de final', 16: 'Octavos de final', 32: 'Dieciseisavos de final' };
  return names[players] ?? `Ronda de ${players}`;
}

/**
 * Eliminación con "los que clasifiquen" (ADMIN+): cuántos clasifican hoy, cómo queda la ronda de
 * ajuste y el botón "Generar cuadro" (rehace solo la eliminación; lo permite `allowedActions`).
 */
@Component({
  selector: 'app-auto-bracket-card',
  imports: [Icon, Modal],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let i = info();
    <section class="auto card" [class.auto--stale]="!i.upToDate" aria-labelledby="auto-title">
      <app-icon [name]="i.upToDate ? 'info' : 'alert'" [size]="20" />
      <div class="auto__text">
        <strong id="auto-title">Cuadro de {{ i.phaseName }}: entran los que clasifiquen</strong>
        <span>
          Hoy clasifican <strong class="numeric">{{ i.qualifiers }}</strong>@if (plan(); as p) {: {{ p }}}.
        </span>
        @if (!i.upToDate) {
          <span>
            @if (i.entrants === null) {
              Todavía no hay cuadro.
            } @else {
              El cuadro actual tiene {{ i.entrants }} lugares.
              @if (i.playedMatches > 0) {
                La eliminación ya empezó: los lugares sin jugador quedan vacantes y su rival gana por W.O.
              }
            }
          </span>
        }
      </div>
      @if (canGenerate() && !i.upToDate) {
        <button type="button" class="btn btn--primary btn--sm" [disabled]="busy()" (click)="confirming.set(true)">Generar cuadro</button>
      } @else if (i.upToDate) {
        <span class="badge badge--success">Al día</span>
      }
    </section>

    <app-modal [open]="confirming()" (closed)="confirming.set(false)" title="¿Generar el cuadro?">
      <p>Se arma {{ i.phaseName }} con los <strong>{{ i.qualifiers }}</strong> que clasifican hoy@if (plan(); as p) {: {{ p }}}.</p>
      <p class="text-muted">Se rehacen todas las partidas de la eliminación: se pierde su programación (fecha, sede y mesa).</p>
      <div modal-actions>
        <button type="button" class="btn btn--ghost" (click)="confirming.set(false)">Cancelar</button>
        <button type="button" class="btn btn--primary" [disabled]="busy()" (click)="generate()">Generar cuadro</button>
      </div>
    </app-modal>
  `,
  styles: `
    .auto { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-3); margin-bottom: var(--space-3);
      border-left: 4px solid var(--color-teal-strong); color: var(--color-ink-soft); }
    .auto--stale { border-left-color: var(--color-warning); }
    .auto__text { flex: 1; min-width: 200px; display: flex; flex-direction: column; gap: 2px; font-size: var(--fs-sm);
      > strong { color: var(--color-ink); } }
  `,
})
export class AutoBracketCard {
  private readonly api = inject(TournamentsApi);
  private readonly toast = inject(ToastService);

  readonly tournamentId = input.required<number>();
  readonly info = input.required<AutoBracketInfo>();
  /** allowedActions.generateBracket */
  readonly canGenerate = input(false);
  readonly generated = output<void>();

  protected readonly confirming = signal(false);
  protected readonly busy = signal(false);

  /** "5 pasan directo a ronda de 64 y 118 juegan la ronda de ajuste (59 partidas)". */
  protected readonly plan = computed(() => {
    const a = this.info().adjustment;
    if (!a) return null;
    if (a.adjustmentPlayers === 0) return `cuadro de ${a.bracketSize}, sin ronda de ajuste`;
    const direct = `${a.direct} ${a.direct === 1 ? 'pasa' : 'pasan'} directo a ${roundName(a.nextRound).toLocaleLowerCase('es')}`;
    return `${direct} y ${a.adjustmentPlayers} juegan la ronda de ajuste (${a.adjustmentMatches} ${a.adjustmentMatches === 1 ? 'partida' : 'partidas'})`;
  });

  protected async generate() {
    this.busy.set(true);
    try {
      await this.api.generateBracket(this.tournamentId());
      this.toast.success('Cuadro generado.');
      this.confirming.set(false);
      this.generated.emit();
    } catch (err) {
      this.toast.error(toFriendlyError(err).message);
    } finally {
      this.busy.set(false);
    }
  }
}
