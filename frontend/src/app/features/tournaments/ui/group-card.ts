import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { StandingRow, TournamentGroup } from '../../../core/api/api.types';
import { PlayerAvatar } from '../../../shared/player-avatar/player-avatar';
import { formatDecimal } from '../../matches/match-format';

/**
 * Tabla de posiciones de un grupo (o de la liga). Se calcula en el backend al vuelo.
 * Celular: Pos, Jugador, Pts, PJ, Prom, MS. Desde md: también PG/PE/PP, carambolas y entradas.
 * Clasificados: franja de color (sólida = confirmado; rayada = provisional).
 */
@Component({
  selector: 'app-group-card',
  imports: [RouterLink, PlayerAvatar],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="group solid" [attr.aria-label]="group().name">
      <header class="group__head">
        <h3>{{ group().name }}</h3>
        <span class="text-muted">{{ group().complete ? 'Terminado' : group().players.length + ' jugadores' }}</span>
      </header>
      <div class="group__scroll">
        <table class="group__table">
          <caption class="visually-hidden">Tabla de posiciones de {{ group().name }}</caption>
          <thead>
            <tr>
              <th scope="col" class="numeric" title="Posición">#</th>
              <th scope="col">Jugador</th>
              <th scope="col" class="numeric" title="Puntos">Pts</th>
              <th scope="col" class="numeric" title="Partidas jugadas">PJ</th>
              <th scope="col" class="numeric md" title="Ganadas">PG</th>
              <th scope="col" class="numeric md" title="Empatadas">PE</th>
              <th scope="col" class="numeric md" title="Perdidas">PP</th>
              <th scope="col" class="numeric md" title="Carambolas a favor">CF</th>
              <th scope="col" class="numeric md" title="Carambolas en contra">CC</th>
              <th scope="col" class="numeric md" title="Entradas">Ent</th>
              <th scope="col" class="numeric" title="Promedio general (carambolas ÷ entradas)">Prom</th>
              <th scope="col" class="numeric" title="Mayor serie">MS</th>
            </tr>
          </thead>
          <tbody>
            @for (r of rows(); track r.playerId) {
              <tr [class]="rowClass(r)">
                <td class="numeric pos">
                  {{ r.eligible ? r.position : '–' }}@if (r.tieUnresolved) {<span class="tie" title="Empate sin resolver: lo define un administrador (sorteo o partida extra)">=</span>}
                </td>
                <td>
                  <span class="group__player">
                    <app-player-avatar [name]="r.player.name" [photoUrl]="r.player.photoUrl" [size]="24" [decorative]="true" />
                    <a [routerLink]="['/jugadores', r.player.id]">{{ r.player.name }}</a>
                    @if (r.withdrawn) {
                      <span class="badge badge--neutral tag">Retirado</span>
                    } @else if (r.qualification === 'MEJOR_POSICION') {
                      <span class="badge badge--success tag" title="Clasifica entre los mejores de su posición">Mejor {{ r.position }}º</span>
                    }
                  </span>
                </td>
                <td class="numeric strong">{{ r.points }}</td>
                <td class="numeric">{{ r.played }}</td>
                <td class="numeric md">{{ r.won }}</td>
                <td class="numeric md">{{ r.drawn }}</td>
                <td class="numeric md">{{ r.lost }}</td>
                <td class="numeric md">{{ r.caromsFor }}</td>
                <td class="numeric md">{{ r.caromsAgainst }}</td>
                <td class="numeric md">{{ r.innings }}</td>
                <td class="numeric">{{ r.innings ? dec(r.average) : '–' }}</td>
                <td class="numeric">{{ r.highRun || '–' }}</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
      @if (hasQualifiers()) {
        <p class="group__legend text-muted">
          <span class="key key--ok" aria-hidden="true"></span> Clasificado
          <span class="key key--maybe" aria-hidden="true"></span> En zona de clasificación (provisional)
        </p>
      }
    </section>
  `,
  styles: `
    .group { border-radius: var(--radius-lg); padding: var(--space-4); min-width: 0; }
    .group__head { display: flex; align-items: baseline; justify-content: space-between; gap: var(--space-2); margin-bottom: var(--space-2);
      h3 { margin: 0; font-size: var(--fs-lg); } span { font-size: var(--fs-xs); } }
    .group__scroll { overflow-x: auto; }
    .group__table { width: 100%; border-collapse: collapse; font-size: var(--fs-sm);
      th { font-size: var(--fs-xs); color: var(--color-muted); text-align: left; font-weight: var(--fw-semibold); padding: var(--space-1) 4px; }
      td { padding: 6px 4px; border-top: 1px solid var(--color-border); }
      .numeric { text-align: right; white-space: nowrap; }
      .md { display: none; } }
    @media (min-width: 768px) { .group__table .md { display: table-cell; } }
    .pos { border-left: 4px solid transparent; }
    .q-ok .pos { border-left-color: var(--color-teal-strong); }
    .q-maybe .pos { border-left: 4px dashed var(--color-teal); }
    .out td { color: var(--color-muted); }
    .strong { font-weight: var(--fw-bold); }
    .tie { margin-left: 2px; color: var(--color-warning); font-weight: var(--fw-bold); cursor: help; }
    .group__player { display: flex; align-items: center; gap: var(--space-2); min-width: 0;
      a { color: var(--color-ink); text-decoration: none; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 22ch; }
      a:hover { text-decoration: underline; } }
    .tag { font-size: 10px; }
    .group__legend { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-1) var(--space-2); margin: var(--space-2) 0 0; font-size: var(--fs-xs); }
    .key { display: inline-block; width: 4px; height: 14px; background: var(--color-teal-strong); }
    .key--maybe { background: none; border-left: 4px dashed var(--color-teal); }
  `,
})
export class GroupCard {
  readonly group = input.required<TournamentGroup>();
  protected readonly dec = formatDecimal;
  protected readonly rows = computed(() => this.group().standings ?? []);
  protected readonly hasQualifiers = computed(() => this.rows().some((r) => r.qualification));

  protected rowClass(r: StandingRow): string {
    if (!r.eligible) return 'out';
    if (!r.qualification) return '';
    return r.qualificationConfirmed ? 'q-ok' : 'q-maybe';
  }
}
