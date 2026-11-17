import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { MatchSide, TournamentMatch } from '../../../core/api/api.types';
import { PlayerAvatar } from '../../../shared/player-avatar/player-avatar';

/**
 * Una partida: P3 · jugador A vs jugador B (o lugares "por definir" como "1º Grupo A").
 * Fondo sólido para que nombres y números se lean perfecto.
 */
@Component({
  selector: 'app-match-card',
  imports: [RouterLink, PlayerAvatar],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <article class="match solid" [class.is-finished]="match().status === 'FINALIZADA'">
      <header class="match__head">
        <span class="match__number numeric">P{{ match().order }}</span>
        @if (showRound() && match().roundName) {
          <span class="match__round">{{ match().roundName }}</span>
        }
        @if (match().status === 'EN_JUEGO') {
          <span class="badge badge--warning">En juego</span>
        } @else if (match().status === 'FINALIZADA') {
          <span class="badge badge--neutral">Finalizada</span>
        }
      </header>
      @for (side of sides(); track $index) {
        <div class="match__side" [class.is-winner]="side.winner" [class.is-pending]="!side.data.player">
          @if (side.data.player; as p) {
            <app-player-avatar [name]="p.name" [photoUrl]="p.photoUrl" [size]="28" [decorative]="true" />
            <a class="match__name" [routerLink]="['/jugadores', p.id]">{{ p.name }}</a>
            @if (side.direct) {
              <span class="badge badge--success match__direct" title="Pasó directo (bye) a esta ronda">Directo</span>
            }
          } @else {
            <span class="match__placeholder" aria-hidden="true"></span>
            <span class="match__name">{{ side.data.label }}</span>
          }
          <span class="match__score numeric">{{ side.score ?? '' }}</span>
        </div>
      }
    </article>
  `,
  styles: `
    .match {
      border-radius: var(--radius-md);
      padding: var(--space-2) var(--space-3);
      min-width: 0;
    }
    .match__head {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      margin-bottom: var(--space-1);
      font-size: var(--fs-xs);
      color: var(--color-muted);
    }
    .match__number { font-weight: var(--fw-bold); color: var(--color-ink-soft); }
    .match__side {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      min-height: 34px;
      font-size: var(--fs-sm);
    }
    .match__side + .match__side { border-top: 1px dashed var(--color-border); }
    .match__name {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      color: var(--color-ink);
      text-decoration: none;
    }
    a.match__name:hover { text-decoration: underline; }
    .is-pending .match__name { color: var(--color-muted); font-style: italic; }
    .match__placeholder {
      width: 28px;
      height: 28px;
      flex-shrink: 0;
      border-radius: 50%;
      border: 2px dashed var(--color-border-strong);
    }
    .is-winner .match__name { font-weight: var(--fw-bold); }
    .match__score { min-width: 2ch; text-align: right; font-weight: var(--fw-bold); }
    .match__direct { font-size: 10px; }
  `,
})
export class MatchCard {
  readonly match = input.required<TournamentMatch>();
  readonly showRound = input(false);
  /** En cuadros: marca "Directo" a quien entra sin jugar la ronda anterior (bye). */
  readonly knockout = input(false);

  protected readonly sides = computed(() => {
    const m = this.match();
    const build = (data: MatchSide, score: number | null) => ({
      data,
      score,
      winner: !!data.player && m.result.winnerId === data.player.id,
      direct: this.knockout() && (m.round ?? 1) > 1 && data.sourceType === 'PLAYER',
    });
    return [build(m.a, m.result.caromsA), build(m.b, m.result.caromsB)];
  });
}
