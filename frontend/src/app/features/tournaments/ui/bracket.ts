import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import type { MatchRound } from '../../../core/api/api.types';
import { MatchCard } from './match-card';

const THIRD_PLACE = 'Tercer puesto';

/**
 * Cuadro de eliminación.
 *  - Computador: columnas por ronda (cuartos → semifinal → final), con el tercer puesto bajo la final.
 *  - Celular: "vista por rondas": se elige la ronda y se ven sus partidas (sin scroll horizontal).
 */
@Component({
  selector: 'app-bracket',
  imports: [MatchCard],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <!-- Celular: selector de ronda -->
    <div class="by-round">
      <div class="segmented by-round__tabs" role="tablist" aria-label="Rondas del cuadro">
        @for (r of rounds(); track r.name; let i = $index) {
          <button
            type="button"
            role="tab"
            class="segmented__btn"
            [class.is-active]="selected() === i"
            [attr.aria-selected]="selected() === i"
            (click)="selected.set(i)"
          >{{ r.name }}</button>
        }
      </div>
      @if (rounds()[selected()]; as round) {
        <div class="by-round__list" role="tabpanel" [attr.aria-label]="round.name">
          @for (m of round.matches; track m.id) {
            <app-match-card [match]="m" [knockout]="true" />
          }
        </div>
      }
    </div>

    <!-- Computador: cuadro por columnas -->
    <div class="bracket" [style.--rounds]="mainRounds().length" aria-hidden="false">
      @for (r of mainRounds(); track r.name; let last = $last) {
        <section class="bracket__round" [attr.aria-label]="r.name">
          <h3 class="bracket__title">{{ r.name }}</h3>
          <div class="bracket__matches">
            @for (m of r.matches; track m.id) {
              <div class="bracket__slot" [class.is-final]="last">
                <app-match-card [match]="m" [knockout]="true" />
              </div>
            }
          </div>
          @if (last && thirdPlace(); as third) {
            <div class="bracket__third">
              <h3 class="bracket__title">{{ third.name }}</h3>
              @for (m of third.matches; track m.id) {
                <app-match-card [match]="m" [knockout]="true" />
              }
            </div>
          }
        </section>
      }
    </div>
  `,
  styles: `
    .bracket { display: none; }
    .by-round__tabs { margin-bottom: var(--space-3); max-width: 100%; }
    .by-round__list { display: grid; gap: var(--space-2); }

    @media (min-width: 1024px) {
      .by-round { display: none; }
      .bracket {
        display: grid;
        grid-template-columns: repeat(var(--rounds), minmax(220px, 1fr));
        gap: var(--space-5);
        overflow-x: auto; /* cuadros muy grandes (32+) */
        padding-bottom: var(--space-2);
      }
      .bracket__round { display: flex; flex-direction: column; }
      .bracket__title {
        margin: 0 0 var(--space-3);
        font-size: var(--fs-sm);
        text-transform: uppercase;
        letter-spacing: 0.06em;
        color: var(--color-muted);
        text-align: center;
      }
      .bracket__matches {
        flex: 1;
        display: flex;
        flex-direction: column;
        justify-content: space-around; /* centra cada partida entre las dos que la alimentan */
        gap: var(--space-3);
      }
      .bracket__slot { position: relative; }
      /* Conector hacia la siguiente ronda */
      .bracket__slot:not(.is-final)::after {
        content: '';
        position: absolute;
        top: 50%;
        right: calc(-1 * var(--space-5));
        width: var(--space-5);
        border-top: 2px solid var(--color-border-strong);
      }
      .is-final :is(app-match-card) { display: block; box-shadow: 0 0 0 2px var(--color-yellow); border-radius: var(--radius-md); }
      .bracket__third { margin-top: var(--space-5); }
    }
  `,
})
export class Bracket {
  readonly rounds = input.required<MatchRound[]>();
  protected readonly selected = signal(0);
  protected readonly mainRounds = computed(() => this.rounds().filter((r) => r.name !== THIRD_PLACE));
  protected readonly thirdPlace = computed(() => this.rounds().find((r) => r.name === THIRD_PLACE) ?? null);
}
