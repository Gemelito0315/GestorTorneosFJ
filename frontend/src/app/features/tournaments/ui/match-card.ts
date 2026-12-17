import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { MatchSide, TournamentMatch } from '../../../core/api/api.types';
import { PlayerAvatar } from '../../../shared/player-avatar/player-avatar';
import { formatAverage, formatDateTime, hasPlayedResult, scoreText } from '../../matches/match-format';

/**
 * Una partida: P3 · jugador A vs jugador B (o lugares "por definir" como "1º Grupo A").
 * Con resultado: carambolas (con la ventaja del hándicap aparte: "12 (+5) = 17"), entradas,
 * promedio y mayor serie; W.O., retiro y desempate. "En juego" se destaca con la mesa.
 */
@Component({
  selector: 'app-match-card',
  imports: [RouterLink, PlayerAvatar],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let m = match();
    <article class="match solid" [class.is-finished]="m.status === 'FINALIZADA'" [class.is-live]="m.status === 'EN_JUEGO'">
      <header class="match__head">
        <span class="match__number numeric">P{{ m.order }}</span>
        @if (showRound() && m.roundName) {
          <span class="match__round">{{ m.roundName }}</span>
        }
        @if (m.status === 'EN_JUEGO') {
          <span class="badge badge--danger live"><span class="live__dot" aria-hidden="true"></span>En juego{{ m.tableNumber ? ' · Mesa ' + m.tableNumber : '' }}{{ m.venueName ? ' (' + m.venueName + ')' : '' }}</span>
        } @else if (m.status === 'FINALIZADA') {
          @if (m.result.outcome === 'WO') {
            <span class="badge badge--warning">W.O.</span>
          } @else if (m.result.outcome === 'RETIRO') {
            <span class="badge badge--warning">Retiro</span>
          } @else {
            <span class="badge badge--neutral">Finalizada</span>
          }
        } @else if (m.scheduledAt || m.tableNumber || m.venueName) {
          <span class="match__when">
            {{ when(m.scheduledAt) }}{{ m.scheduledAt && (m.tableNumber || m.venueName) ? ' · ' : '' }}{{ m.tableNumber ? 'Mesa ' + m.tableNumber : '' }}{{ m.venueName ? ' (' + m.venueName + ')' : '' }}
          </span>
        }
      </header>
      @for (side of sides(); track $index) {
        <div class="match__side" [class.is-winner]="side.winner" [class.is-pending]="!side.data.player">
          @if (side.data.rank !== null) {
            <span class="match__seed" title="Clasificado #{{ side.data.rank }}">#{{ side.data.rank }}</span>
          }
          @if (side.data.player; as p) {
            <app-player-avatar [name]="p.name" [photoUrl]="p.photoUrl" [size]="28" [decorative]="true" />
            <a class="match__name" [routerLink]="['/jugadores', p.id]">{{ p.name }}</a>
            @if (side.data.withdrawn) {
              <span class="badge badge--neutral tag" title="Se retiró del torneo">Retirado</span>
            } @else if (side.data.absent) {
              <span class="badge badge--danger tag" title="No se presentó al torneo">No se presentó</span>
            } @else if (side.direct) {
              <span class="badge badge--success tag match__direct" title="Pasó directo (bye) a esta ronda">Directo</span>
            }
          } @else {
            <span class="match__placeholder" aria-hidden="true"></span>
            <span class="match__name">{{ side.data.label }}</span>
          }
          @if (side.score) {
            <span class="match__score numeric" [attr.title]="side.scoreTitle">{{ side.score }}</span>
          } @else if (side.winner && m.result.outcome !== 'NORMAL') {
            <span class="match__score">✓</span>
          }
        </div>
      }
      @if (setsLine(); as line) {
        <p class="match__foot match__sets numeric">{{ line }}</p>
      }
      @if (played()) {
        <p class="match__foot numeric">
          {{ inningsText() }} entr. · Prom. {{ avg(m.result.caromsA, m.result.inningsA) }} / {{ avg(m.result.caromsB, m.result.inningsB) }}
          · MS {{ m.result.highRunA }} / {{ m.result.highRunB }}
          @if (m.result.tiebreakA !== null) { · Desempate {{ m.result.tiebreakA }}-{{ m.result.tiebreakB }} }
        </p>
      } @else if (m.status === 'FINALIZADA' && m.result.outcomeNote) {
        <p class="match__foot">{{ m.result.outcomeNote }}</p>
      } @else if (m.status === 'FINALIZADA' && !m.result.winnerSide && m.result.outcome === 'NORMAL') {
        <p class="match__foot">Empate</p>
      }
    </article>
  `,
  styles: `
    .match { border-radius: var(--radius-md); padding: var(--space-2) var(--space-3); min-width: 0; }
    .match.is-live { box-shadow: 0 0 0 2px var(--color-danger); }
    .match__head { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2); margin-bottom: var(--space-1); font-size: var(--fs-xs); color: var(--color-muted); }
    .match__number { font-weight: var(--fw-bold); color: var(--color-ink-soft); }
    .match__when { margin-left: auto; }
    .live { display: inline-flex; align-items: center; gap: 4px; }
    .live__dot { width: 7px; height: 7px; border-radius: 50%; background: currentColor; animation: pulse 1.4s ease-in-out infinite; }
    @keyframes pulse { 50% { opacity: 0.25; } }
    @media (prefers-reduced-motion: reduce) { .live__dot { animation: none; } }
    .match__side { display: flex; align-items: center; gap: var(--space-2); min-height: 34px; font-size: var(--fs-sm); }
    .match__side + .match__side { border-top: 1px dashed var(--color-border); }
    .match__seed { flex-shrink: 0; min-width: 24px; padding: 1px 4px; border-radius: var(--radius-sm); background: var(--color-info-bg); color: var(--color-info); font-size: var(--fs-xs); font-weight: var(--fw-bold); text-align: center; font-variant-numeric: tabular-nums; }
    .match__name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--color-ink); text-decoration: none; }
    a.match__name:hover { text-decoration: underline; }
    .is-pending .match__name { color: var(--color-muted); font-style: italic; }
    .match__placeholder { width: 28px; height: 28px; flex-shrink: 0; border-radius: 50%; border: 2px dashed var(--color-border-strong); }
    .is-winner .match__name { font-weight: var(--fw-bold); }
    .match__score { text-align: right; font-weight: var(--fw-bold); white-space: nowrap; }
    .is-finished .match__side:not(.is-winner) .match__score { color: var(--color-ink-soft); font-weight: var(--fw-medium); }
    .tag { font-size: 10px; }
    .match__foot { margin: var(--space-1) 0 0; font-size: var(--fs-xs); color: var(--color-muted); }
  `,
})
export class MatchCard {
  readonly match = input.required<TournamentMatch>();
  readonly showRound = input(false);
  /** En cuadros: marca "Directo" a quien entra sin jugar la ronda anterior (bye). */
  readonly knockout = input(false);

  protected readonly when = formatDateTime;
  protected readonly avg = formatAverage;
  protected readonly played = computed(() => hasPlayedResult(this.match()));
  /** Entradas de cada jugador: "25" si son iguales, "25 / 24" si la amarilla jugó una menos (sin contrasalida). */
  protected readonly inningsText = computed(() => {
    const { inningsA, inningsB } = this.match().result;
    return inningsA === inningsB ? `${inningsA}` : `${inningsA} / ${inningsB}`;
  });

  protected readonly setsLine = computed(() => {
    const sets = this.match().result.sets;
    if (!sets?.length) return null;
    return `Sets: ${sets.map((s) => `${s.caromsA}-${s.caromsB}`).join(', ')}`;
  });

  protected readonly sides = computed(() => {
    const m = this.match();
    const hasSets = m.result.setsA !== null && m.result.setsA !== undefined && m.result.setsB !== null && m.result.setsB !== undefined;
    const build = (data: MatchSide, side: 'A' | 'B', caroms: number | null, sets: number | null | undefined) => ({
      data,
      score: hasSets
        ? `${sets}`
        : m.result.outcome === 'NORMAL'
          ? scoreText(caroms, data.advantage)
          : '',
      scoreTitle: hasSets
        ? 'Sets ganados'
        : data.advantage
          ? 'Carambolas (+ventaja por hándicap) = puntaje'
          : null,
      winner: m.status === 'FINALIZADA' && m.result.winnerSide === side,
      direct: this.knockout() && (m.round ?? 1) > 1 && data.sourceType === 'PLAYER',
    });
    return [
      build(m.a, 'A', m.result.caromsA, m.result.setsA),
      build(m.b, 'B', m.result.caromsB, m.result.setsB),
    ];
  });
}
