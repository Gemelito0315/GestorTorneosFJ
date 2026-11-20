import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { PlayerAvatar } from '../../../shared/player-avatar/player-avatar';
import { formatDateTime, formatDecimal, scoreText } from '../../matches/match-format';
import { type HistoryItem, RESULT_BADGE, RESULT_LABELS, endingLabel, stageText } from '../stats-api';

/**
 * Historial de partidas como lista de tarjetas (se lee bien en celular y en escritorio).
 * Con hándicap el marcador muestra la ventaja aparte: "12 (+5) = 17"; la ventaja y los tiros de
 * desempate nunca entran en el promedio ni en la serie.
 */
@Component({
  selector: 'app-match-history-list',
  imports: [RouterLink, PlayerAvatar],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ul class="history">
      @for (m of items(); track m.matchId) {
        <li class="item solid">
          <div class="item__head">
            <span class="badge" [class]="resultBadge[m.result]">{{ resultLabel[m.result] }}</span>
            <a class="item__rival" [routerLink]="['/jugadores', m.opponent.id]">
              <app-player-avatar [name]="m.opponent.name" [photoUrl]="m.opponent.photoUrl" [size]="28" [decorative]="true" />
              <span>vs {{ m.opponent.name }}</span>
            </a>
            @if (ending(m); as e) {
              <span class="badge" [class.badge--warning]="m.ending === 'WO'" [class.badge--danger]="m.ending === 'RETIRO'" [class.badge--neutral]="m.ending === 'DESEMPATE'">{{ e }}</span>
            }
          </div>
          @if (m.caromsFor !== null) {
            <p class="item__score numeric">
              <strong>{{ score(m.caromsFor, m.advantageFor) }}</strong> – {{ score(m.caromsAgainst, m.advantageAgainst) }}
            </p>
            <dl class="item__nums numeric">
              <div><dt>Entradas</dt><dd>{{ m.innings }}</dd></div>
              <div><dt>Promedio</dt><dd>{{ fmt(m.average!) }}</dd></div>
              <div>
                <dt>Serie</dt>
                <dd>{{ m.highRun }}@if (m.highRunInning) {<small class="ent"> (ent. {{ m.highRunInning }})</small>}</dd>
              </div>
            </dl>
          } @else {
            <p class="item__score text-muted">{{ m.note ?? 'Sin números' }} · no cuenta para promedios</p>
          }
          <p class="item__where text-muted">
            @if (showTournament()) {
              <a [routerLink]="['/torneos', m.tournament.id]">{{ m.tournament.name }}</a> ·
            }
            {{ stage(m) }}
            @if (m.playedAt) { · {{ date(m.playedAt) }} }
          </p>
        </li>
      }
    </ul>
  `,
  styles: `
    @use 'tokens';
    .history {
      display: grid;
      gap: var(--space-3);
      margin: 0;
      padding: 0;
      list-style: none;
      @include tokens.up(lg) { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    }
    .item {
      display: flex;
      flex-direction: column;
      gap: var(--space-2);
      padding: var(--space-3) var(--space-4);
      border-radius: var(--radius-lg);
      p { margin: 0; }
    }
    .item__head { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2); }
    .item__rival {
      display: inline-flex;
      align-items: center;
      gap: var(--space-2);
      min-width: 0;
      color: var(--color-ink);
      font-weight: var(--fw-semibold);
      text-decoration: none;
      &:hover span { text-decoration: underline; }
    }
    .item__score { font-size: var(--fs-lg); }
    .item__nums {
      display: flex;
      gap: var(--space-5);
      margin: 0;
      font-size: var(--fs-sm);
      dt { color: var(--color-muted); font-size: var(--fs-xs); }
      dd { margin: 0; font-weight: var(--fw-semibold); }
      .ent { font-weight: var(--fw-regular); color: var(--color-muted); }
    }
    .item__where { font-size: var(--fs-xs); a { color: inherit; } }
  `,
})
export class MatchHistoryList {
  readonly items = input.required<HistoryItem[]>();
  /** false cuando la lista ya está filtrada por un torneo. */
  readonly showTournament = input(true);

  protected readonly resultLabel = RESULT_LABELS;
  protected readonly resultBadge = RESULT_BADGE;
  protected readonly ending = endingLabel;
  protected readonly stage = stageText;
  protected readonly date = formatDateTime;
  protected readonly fmt = formatDecimal;
  protected readonly score = scoreText;
}
