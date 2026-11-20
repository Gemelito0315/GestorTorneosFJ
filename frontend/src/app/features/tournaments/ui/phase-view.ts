import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import type { Tiebreaker, TournamentPhase } from '../../../core/api/api.types';
import { TIEBREAKER_LABELS } from '../tournament-labels';
import { Bracket } from './bracket';
import { GroupCard } from './group-card';
import { MatchCard } from './match-card';
import { OverallStandingsCard } from './overall-standings-card';

/** Contenido de una fase: grupos/liga con sus jornadas, o el cuadro de eliminación. */
@Component({
  selector: 'app-phase-view',
  imports: [Bracket, GroupCard, MatchCard, OverallStandingsCard],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (phase().type === 'ELIMINACION') {
      @if (phase().settings.bracket; as b) {
        <p class="text-muted phase-meta">
          {{ b.entrants }} jugadores{{ b.auto ? ' (los que clasificaron)' : '' }}
          @if (b.byes) {
            · {{ b.byes }} {{ b.byes === 1 ? 'pasa' : 'pasan' }} directo a {{ secondRound() }} y {{ b.entrants - b.byes }} juegan la ronda de ajuste
          }
          @if (b.thirdPlaceMatch) { · con partido por el tercer puesto }
        </p>
      }
      <app-bracket [rounds]="phase().rounds" />
    } @else {
      @if (phase().groups.length > 1) {
        <div class="view-switch-bar">
          <div class="segmented" role="group" aria-label="Modo de visualización de posiciones">
            <button type="button" class="segmented__btn" [class.is-active]="viewMode() === 'groups'"
                    [attr.aria-pressed]="viewMode() === 'groups'" (click)="viewMode.set('groups')">
              Por grupos ({{ phase().groups.length }})
            </button>
            <button type="button" class="segmented__btn" [class.is-active]="viewMode() === 'overall'"
                    [attr.aria-pressed]="viewMode() === 'overall'" (click)="viewMode.set('overall')">
              Tabla general ({{ overallRows().length }})
            </button>
          </div>
        </div>
      }

      @if (viewMode() === 'overall' && phase().overallStandings?.length) {
        <app-overall-standings-card [rows]="overallRows()" [complete]="phaseComplete()" [criteria]="criteria()" [showDiff]="showDiff()" />
      } @else {
        <div class="grid groups" [style.--grid-cols]="phase().groups.length > 1 ? 2 : 1">
          @for (g of phase().groups; track g.id) {
            <app-group-card [group]="g" [showDiff]="showDiff()" />
          }
        </div>
      }

      <section class="rounds" aria-label="Partidas">
        <div class="rounds__head">
          <h3>Partidas</h3>
          @if (phase().groups.length > 1) {
            <label>
              <span class="visually-hidden">Filtrar por grupo</span>
              <select class="form-control" (change)="groupFilter.set(+$any($event.target).value || null)">
                <option value="">Todos los grupos</option>
                @for (g of phase().groups; track g.id) {
                  <option [value]="g.id">{{ g.name }}</option>
                }
              </select>
            </label>
          }
        </div>
        @for (r of visibleRounds(); track r.name) {
          <div class="round">
            <h4 class="round__title">{{ r.name }}</h4>
            <div class="round__matches">
              @for (m of r.matches; track m.id) {
                <app-match-card [match]="m" />
              }
            </div>
          </div>
        }
      </section>
    }
  `,
  styles: `
    .phase-meta { font-size: var(--fs-sm); margin-bottom: var(--space-3); }
    .view-switch-bar { display: flex; align-items: center; justify-content: flex-start; margin-bottom: var(--space-4); }
    .groups { margin-bottom: var(--space-5); }
    @media (min-width: 1280px) { .groups { grid-template-columns: repeat(var(--grid-cols), minmax(0, 1fr)); } }
    .rounds__head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-2);
      margin-bottom: var(--space-3);
      h3 { margin: 0; font-size: var(--fs-xl); }
      select { min-width: 200px; }
    }
    .round { margin-bottom: var(--space-4); }
    .round__title {
      margin: 0 0 var(--space-2);
      font-size: var(--fs-sm);
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--color-muted);
    }
    .round__matches {
      display: grid;
      gap: var(--space-2);
      grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
    }
  `,
})
export class PhaseView {
  readonly phase = input.required<TournamentPhase>();
  protected readonly groupFilter = signal<number | null>(null);
  protected readonly viewMode = signal<'groups' | 'overall'>('groups');

  protected readonly overallRows = computed(() => this.phase().overallStandings ?? []);
  protected readonly phaseComplete = computed(() => this.phase().groups.every((g) => g.complete));
  /** Criterios del formato para comparar entre grupos: Puntos primero, sin enfrentamiento directo. */
  protected readonly criteria = computed(() => {
    const list = this.phase().settings.rules?.tiebreakers ?? ['POINTS'];
    const ordered: Tiebreaker[] = list.includes('POINTS') ? [...list] : ['POINTS', ...list];
    return ordered.filter((t) => t !== 'HEAD_TO_HEAD').map((t) => TIEBREAKER_LABELS[t]).join(' › ');
  });

  /** Nombre de la ronda a la que pasan directo los que tienen bye ("Ronda de 64", "Semifinal"…). */
  protected readonly secondRound = computed(() => {
    const names = [...new Set(this.phase().matches.map((m) => m.roundName).filter((n) => !!n))];
    return (names[1] ?? 'la segunda ronda').toLocaleLowerCase('es');
  });

  /** Columna Dif. en las tablas solo si el formato desempata por diferencia de carambolas. */
  protected readonly showDiff = computed(() => (this.phase().settings.rules?.tiebreakers ?? []).includes('CAROM_DIFFERENCE'));

  protected readonly visibleRounds = computed(() => {
    const filter = this.groupFilter();
    return this.phase()
      .rounds.map((r) => ({ ...r, matches: filter ? r.matches.filter((m) => m.groupId === filter) : r.matches }))
      .filter((r) => r.matches.length > 0);
  });
}
