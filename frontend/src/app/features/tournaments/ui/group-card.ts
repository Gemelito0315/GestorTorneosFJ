import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { TournamentGroup } from '../../../core/api/api.types';
import { PlayerAvatar } from '../../../shared/player-avatar/player-avatar';

/**
 * Grupo con sus jugadores. La tabla de posiciones (PJ, PG, PTS, promedio…) se llenará
 * en el paso de partidas; por ahora se muestra la lista con la siembra.
 */
@Component({
  selector: 'app-group-card',
  imports: [RouterLink, PlayerAvatar],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="group solid" [attr.aria-label]="group().name">
      <header class="group__head">
        <h3>{{ group().name }}</h3>
        <span class="text-muted numeric">{{ group().players.length }} jugadores</span>
      </header>
      <table class="group__table">
        <thead>
          <tr>
            <th scope="col">Jugador</th>
            <th scope="col" class="numeric" title="Partidas jugadas">PJ</th>
            <th scope="col" class="numeric" title="Puntos">PTS</th>
          </tr>
        </thead>
        <tbody>
          @for (m of group().players; track m.enrollmentId) {
            <tr>
              <td>
                <span class="group__player">
                  <app-player-avatar [name]="m.player.name" [photoUrl]="m.player.photoUrl" [size]="28" [decorative]="true" />
                  <a [routerLink]="['/jugadores', m.player.id]">{{ m.player.name }}</a>
                  @if (m.seed) {
                    <span class="badge badge--neutral" [title]="'Cabeza de serie ' + m.seed">#{{ m.seed }}</span>
                  }
                </span>
              </td>
              <td class="numeric">–</td>
              <td class="numeric">–</td>
            </tr>
          }
        </tbody>
      </table>
      <p class="group__note text-muted">Las posiciones se actualizan al cargar resultados.</p>
    </section>
  `,
  styles: `
    .group { border-radius: var(--radius-lg); padding: var(--space-4); }
    .group__head {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: var(--space-2);
      margin-bottom: var(--space-2);
      h3 { margin: 0; font-size: var(--fs-lg); }
      span { font-size: var(--fs-xs); }
    }
    .group__table {
      width: 100%;
      border-collapse: collapse;
      font-size: var(--fs-sm);
      th { font-size: var(--fs-xs); color: var(--color-muted); text-align: left; font-weight: var(--fw-semibold); padding: var(--space-1) 0; }
      td { padding: var(--space-1) 0; border-top: 1px solid var(--color-border); }
      .numeric { text-align: right; width: 3.5ch; }
    }
    .group__player {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      min-width: 0;
      a { color: var(--color-ink); text-decoration: none; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      a:hover { text-decoration: underline; }
    }
    .group__note { margin: var(--space-2) 0 0; font-size: var(--fs-xs); }
  `,
})
export class GroupCard {
  readonly group = input.required<TournamentGroup>();
}
