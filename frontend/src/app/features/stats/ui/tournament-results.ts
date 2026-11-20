import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Icon } from '../../../shared/icon/icon';
import { formatDecimal } from '../../matches/match-format';
import { STATUS_LABELS, formatDate } from '../../tournaments/tournament-labels';
import { PLACEMENT_BADGE, type PlayerTournament, placementText } from '../stats-api';

const PODIUM = new Set(['CAMPEON', 'SUBCAMPEON', 'TERCERO']);

/** Torneos jugados con su posición final y sus números en cada torneo. */
@Component({
  selector: 'app-tournament-results',
  imports: [RouterLink, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ul class="tournaments">
      @for (t of tournaments(); track t.id) {
        <li class="t solid">
          <div class="t__head">
            <a class="t__name" [routerLink]="['/torneos', t.id]">{{ t.name }}</a>
            <span class="badge" [class]="t.placement ? badge[t.placement.kind] : 'badge--neutral'">
              @if (t.placement && podium.has(t.placement.kind)) {
                <app-icon name="trophy" [size]="12" />
              }
              {{ text(t) }}
            </span>
          </div>
          <p class="t__meta text-muted">
            {{ date(t.startDate) }} · {{ status[t.status] }}
            @if (t.placement?.groupName && t.placement?.kind !== 'ELIMINADO') { · {{ t.placement!.groupName }} }
          </p>
          @if (t.stats.played) {
            <dl class="t__nums numeric">
              <div><dt>PJ</dt><dd>{{ t.stats.played }}</dd></div>
              <div><dt>G-E-P</dt><dd>{{ t.stats.won }}-{{ t.stats.drawn }}-{{ t.stats.lost }}</dd></div>
              <div><dt>Prom. gral</dt><dd>{{ t.stats.innings ? fmt(t.stats.average) : '–' }}</dd></div>
              <div><dt>Prom. part.</dt><dd>{{ t.stats.innings ? fmt(t.stats.bestMatchAverage) : '–' }}</dd></div>
              <div>
                <dt>Serie</dt>
                <dd>{{ t.stats.highRun || '–' }}@if (t.stats.highRun && t.stats.highRunInning) {<small class="ent"> (ent. {{ t.stats.highRunInning }})</small>}</dd>
              </div>
            </dl>
          }
        </li>
      } @empty {
        <li class="text-muted">Todavía no ha jugado torneos.</li>
      }
    </ul>
  `,
  styles: `
    @use 'tokens';
    .tournaments {
      display: grid;
      gap: var(--space-3);
      margin: 0;
      padding: 0;
      list-style: none;
      @include tokens.up(lg) { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    }
    .t { padding: var(--space-3) var(--space-4); border-radius: var(--radius-lg); }
    .t__head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--space-2); }
    .t__name { color: var(--color-ink); font-weight: var(--fw-semibold); text-decoration: none; &:hover { text-decoration: underline; } }
    .t__meta { margin: var(--space-1) 0 0; font-size: var(--fs-xs); }
    .t__nums {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2) var(--space-5);
      margin: var(--space-2) 0 0;
      font-size: var(--fs-sm);
      dt { color: var(--color-muted); font-size: var(--fs-xs); }
      dd { margin: 0; font-weight: var(--fw-semibold); }
      .ent { font-weight: var(--fw-regular); color: var(--color-muted); }
    }
  `,
})
export class TournamentResults {
  readonly tournaments = input.required<PlayerTournament[]>();

  protected readonly badge = PLACEMENT_BADGE;
  protected readonly podium = PODIUM;
  protected readonly status = STATUS_LABELS;
  protected readonly text = placementText;
  protected readonly date = formatDate;
  protected readonly fmt = formatDecimal;
}
