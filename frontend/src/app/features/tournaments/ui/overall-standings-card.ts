import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { OverallStandingRow } from '../../../core/api/api.types';
import { PlayerAvatar } from '../../../shared/player-avatar/player-avatar';
import { formatDecimal } from '../../matches/match-format';

/**
 * Tabla General de Posiciones unificada (Ranking Global de Fase de Grupos).
 * Ordena a todos los participantes del torneo aplicando la jerarquía oficial:
 * 1. Puntos (Pts)
 * 2. Promedio General (Prom = CF / Ent)
 * 3. Serie Mayor (MS)
 * 4. Carambolas a favor (CF)
 */
@Component({
  selector: 'app-overall-standings-card',
  imports: [RouterLink, PlayerAvatar],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="overall solid" aria-label="Tabla general de clasificación">
      <header class="overall__head">
        <div class="overall__titles">
          <h3>Tabla general de clasificación</h3>
          <p class="text-muted overall__subtitle">
            {{ rows().length }} jugadores · Criterio: Pts &gt; Promedio &gt; Serie Mayor &gt; Carambolas
          </p>
        </div>
        <span class="badge" [class.badge--success]="complete()" [class.badge--neutral]="!complete()">
          {{ complete() ? 'Fase terminada' : 'En disputa' }}
        </span>
      </header>

      <div class="overall__scroll">
        <table class="overall__table">
          <caption class="visually-hidden">Tabla general de posiciones de la fase de grupos</caption>
          <thead>
            <tr>
              <th scope="col" class="numeric" title="Posición general">#</th>
              <th scope="col">Jugador</th>
              <th scope="col">Grupo</th>
              <th scope="col" class="numeric" title="Puntos">Pts</th>
              <th scope="col" class="numeric" title="Partidas jugadas">PJ</th>
              <th scope="col" class="numeric md" title="Ganadas">PG</th>
              <th scope="col" class="numeric md" title="Empatadas">PE</th>
              <th scope="col" class="numeric md" title="Perdidas">PP</th>
              <th scope="col" class="numeric md" title="Carambolas a favor">CF</th>
              <th scope="col" class="numeric md" title="Carambolas en contra">CC</th>
              <th scope="col" class="numeric md" title="Entradas">Ent</th>
              <th scope="col" class="numeric" title="Promedio general (CF ÷ Ent)">Prom</th>
              <th scope="col" class="numeric" title="Mayor serie">MS</th>
            </tr>
          </thead>
          <tbody>
            @for (r of rows(); track r.playerId) {
              <tr [class]="rowClass(r)">
                <td class="numeric pos">
                  {{ r.eligible ? r.position : '–' }}@if (r.tieUnresolved) {<span class="tie" title="Empate sin resolver: requiere orden manual">=</span>}
                </td>
                <td>
                  <span class="overall__player">
                    <app-player-avatar [name]="r.player.name" [photoUrl]="r.player.photoUrl" [size]="24" [decorative]="true" />
                    <a [routerLink]="['/jugadores', r.player.id]">{{ r.player.name }}</a>
                    @if (r.withdrawn) {
                      <span class="badge badge--neutral tag">Retirado</span>
                    } @else if (r.seed !== null) {
                      <span class="badge badge--primary tag" title="Sembrado para la fase final">#{{ r.seed }}</span>
                    }
                  </span>
                </td>
                <td>
                  <span class="badge badge--neutral group-tag">{{ r.groupName }} ({{ r.groupPosition }}º)</span>
                </td>
                <td class="numeric strong">{{ r.points }}</td>
                <td class="numeric">{{ r.played }}</td>
                <td class="numeric md">{{ r.won }}</td>
                <td class="numeric md">{{ r.drawn }}</td>
                <td class="numeric md">{{ r.lost }}</td>
                <td class="numeric md">{{ r.caromsFor }}</td>
                <td class="numeric md">{{ r.caromsAgainst }}</td>
                <td class="numeric md">{{ r.innings }}</td>
                <td class="numeric strong-prom">{{ r.innings ? dec(r.average) : '–' }}</td>
                <td class="numeric">{{ r.highRun || '–' }}</td>
              </tr>
            }
          </tbody>
        </table>
      </div>

      <footer class="overall__foot text-muted">
        <span class="key key--ok" aria-hidden="true"></span> Clasificado al cuadro final
        <span class="key key--maybe" aria-hidden="true"></span> En zona de clasificación (provisional)
        <span class="overall__rule-note">Orden de siembra: Clasificado #1 vs último clasificado</span>
      </footer>
    </section>
  `,
  styles: `
    .overall { border-radius: var(--radius-lg); padding: var(--space-4); min-width: 0; margin-bottom: var(--space-5); }
    .overall__head { display: flex; align-items: flex-start; justify-content: space-between; gap: var(--space-3); margin-bottom: var(--space-3);
      h3 { margin: 0; font-size: var(--fs-lg); } }
    .overall__subtitle { font-size: var(--fs-xs); margin: var(--space-1) 0 0; }
    .overall__scroll { overflow-x: auto; }
    .overall__table { width: 100%; border-collapse: collapse; font-size: var(--fs-sm);
      th { font-size: var(--fs-xs); color: var(--color-muted); text-align: left; font-weight: var(--fw-semibold); padding: var(--space-1) 6px; }
      td { padding: 8px 6px; border-top: 1px solid var(--color-border); }
      .numeric { text-align: right; white-space: nowrap; }
      .md { display: none; } }
    @media (min-width: 768px) { .overall__table .md { display: table-cell; } }
    .pos { border-left: 4px solid transparent; width: 4ch; font-weight: var(--fw-semibold); }
    .q-ok .pos { border-left-color: var(--color-teal-strong); }
    .q-maybe .pos { border-left: 4px dashed var(--color-teal); }
    .out td { color: var(--color-muted); }
    .strong { font-weight: var(--fw-bold); color: var(--color-ink); }
    .strong-prom { font-weight: var(--fw-semibold); color: var(--color-ink-soft); }
    .tie { margin-left: 2px; color: var(--color-warning); font-weight: var(--fw-bold); cursor: help; }
    .group-tag { font-size: 11px; white-space: nowrap; }
    .overall__player { display: flex; align-items: center; gap: var(--space-2); min-width: 0;
      a { color: var(--color-ink); text-decoration: none; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 24ch; }
      a:hover { text-decoration: underline; } }
    .tag { font-size: 10px; }
    .overall__foot { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-3); margin-top: var(--space-3); font-size: var(--fs-xs); }
    .overall__rule-note { margin-left: auto; font-style: italic; }
    .key { display: inline-block; width: 12px; height: 12px; border-radius: 2px; vertical-align: middle; }
    .key--ok { background: var(--color-teal-strong); }
    .key--maybe { border: 2px dashed var(--color-teal); }
  `,
})
export class OverallStandingsCard {
  readonly rows = input.required<OverallStandingRow[]>();
  readonly complete = input(false);

  protected readonly dec = formatDecimal;

  protected rowClass(r: OverallStandingRow): string {
    if (!r.eligible) return 'out';
    if (r.qualificationConfirmed) return 'q-ok';
    if (r.qualification) return 'q-maybe';
    return 'out';
  }
}

