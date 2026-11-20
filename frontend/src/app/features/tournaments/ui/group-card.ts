import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { StandingRow, TournamentGroup } from '../../../core/api/api.types';
import { PlayerAvatar } from '../../../shared/player-avatar/player-avatar';
import { formatDecimal, signedNumber } from '../../matches/match-format';
import { ObservationTag } from './observation-tag';

/**
 * Tabla de posiciones de un grupo (o de la liga). Se calcula en el backend al vuelo.
 * Columnas como en las planillas de los torneos: Serie, Ent. serie, Car., Ent., Prom. particular,
 * Prom. general y Pts (la posición es la primera columna). Celular: #, Jugador, Serie, Prom. gral y
 * Pts. Las columnas dependen del ancho de la TARJETA (container queries), no de la ventana: con
 * dos grupos por fila la tarjeta es angosta aunque la pantalla sea ancha. Desde 480 px de tarjeta:
 * PJ, Ent. serie, Car., Ent., Prom. part. y Dif. (si el formato desempata por diferencia de
 * carambolas); desde 620 px también PG/PE/PP.
 * Clasificados: franja de color (sólida = confirmado; rayada = provisional).
 * OBSERVACIÓN (directo / ronda de ajuste / eliminado, cuando la fase de grupos terminó): columna
 * desde 620 px de tarjeta; más angosta, debajo del nombre.
 */
@Component({
  selector: 'app-group-card',
  imports: [RouterLink, PlayerAvatar, ObservationTag],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="group solid" [attr.aria-label]="group().name">
      <header class="group__head">
        <h3>{{ group().name }}</h3>
        <span class="text-muted">{{ group().complete ? 'Terminado' : group().players.length + ' jugadores' }}</span>
      </header>
      @if (group().table; as tb) {
        <p class="group__where">
          <span>Mesa {{ tb.tableNumber }}{{ tb.venueName ? ' · ' + tb.venueName : '' }}</span>
          @if (tb.after) {
            <span class="badge badge--warning" title="Comparte la mesa: juega cuando termine el grupo anterior">Después del {{ tb.after }}</span>
          }
        </p>
      }
      <div class="group__scroll">
        <table class="group__table">
          <caption class="visually-hidden">Tabla de posiciones de {{ group().name }}</caption>
          <thead>
            <tr>
              <th scope="col" class="numeric" title="Posición">#</th>
              <th scope="col">Jugador</th>
              <th scope="col" class="numeric md" title="Partidas jugadas">PJ</th>
              <th scope="col" class="numeric md wide" title="Ganadas">PG</th>
              <th scope="col" class="numeric md wide" title="Empatadas">PE</th>
              <th scope="col" class="numeric md wide" title="Perdidas">PP</th>
              <th scope="col" class="numeric" title="Mayor serie">Serie</th>
              <th scope="col" class="numeric md" title="Entrada en que hizo la mayor serie (la primera vez)">Ent. serie</th>
              <th scope="col" class="numeric md" title="Carambolas">Car.</th>
              <th scope="col" class="numeric md" title="Entradas">Ent.</th>
              <th scope="col" class="numeric md" title="Promedio particular: el mejor de una sola partida">Prom. part.</th>
              <th scope="col" class="numeric" title="Promedio general (carambolas ÷ entradas)">Prom. gral</th>
              @if (showDiff()) {
                <th scope="col" class="numeric md" title="Diferencia de carambolas (a favor − en contra)">Dif.</th>
              }
              <th scope="col" class="numeric" title="Puntos">Pts</th>
              @if (hasObservations()) {
                <th scope="col" class="md wide" title="Qué le toca en la eliminación">Observación</th>
              }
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
                    <span class="group__name">
                      <a [routerLink]="['/jugadores', r.player.id]">{{ r.player.name }}</a>
                      @if (r.withdrawn || r.qualification === 'MEJOR_POSICION' || r.observation) {
                        <span class="group__tags">
                          @if (r.withdrawn) {
                            <span class="badge badge--neutral tag">Retirado</span>
                          } @else if (r.qualification === 'MEJOR_POSICION') {
                            <span class="badge badge--success tag" title="Clasifica entre los mejores de su posición">Mejor {{ r.position }}º</span>
                          }
                          @if (r.observation) {
                            <app-observation-tag class="obs-inline" [text]="r.observation" />
                          }
                        </span>
                      }
                    </span>
                  </span>
                </td>
                <td class="numeric md">{{ r.played }}</td>
                <td class="numeric md wide">{{ r.won }}</td>
                <td class="numeric md wide">{{ r.drawn }}</td>
                <td class="numeric md wide">{{ r.lost }}</td>
                <td class="numeric">{{ r.highRun || '–' }}</td>
                <td class="numeric md">{{ r.highRunInning ?? '–' }}</td>
                <td class="numeric md">{{ r.caromsFor }}</td>
                <td class="numeric md">{{ r.innings }}</td>
                <td class="numeric md">{{ r.innings ? dec(r.bestMatchAverage) : '–' }}</td>
                <td class="numeric">{{ r.innings ? dec(r.average) : '–' }}</td>
                @if (showDiff()) {
                  <td class="numeric md">{{ signed(r.caromDiff) }}</td>
                }
                <td class="numeric strong">{{ r.points }}</td>
                @if (hasObservations()) {
                  <td class="md wide">@if (r.observation) {<app-observation-tag [text]="r.observation" />}</td>
                }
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
    .group { border-radius: var(--radius-lg); padding: var(--space-4); min-width: 0; container-type: inline-size; }
    .group__head { display: flex; align-items: baseline; justify-content: space-between; gap: var(--space-2); margin-bottom: var(--space-2);
      h3 { margin: 0; font-size: var(--fs-lg); } span { font-size: var(--fs-xs); } }
    .group__where { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2); margin: 0 0 var(--space-2); font-size: var(--fs-xs); color: var(--color-muted); }
    .group__scroll { overflow-x: auto; }
    .group__table { width: 100%; border-collapse: collapse; font-size: var(--fs-sm);
      th { font-size: var(--fs-xs); color: var(--color-muted); text-align: left; font-weight: var(--fw-semibold); padding: var(--space-1) 4px; line-height: 1.15; vertical-align: bottom; }
      th.numeric { white-space: normal; }
      td { padding: 6px 4px; border-top: 1px solid var(--color-border); }
      .numeric { text-align: right; white-space: nowrap; }
      .md { display: none; } }
    @container (min-width: 480px) { .group__table .md { display: table-cell; } .group__table .wide { display: none; } }
    @container (min-width: 620px) { .group__table .wide { display: table-cell; } .obs-inline { display: none; } }
    .pos { border-left: 4px solid transparent; }
    .q-ok .pos { border-left-color: var(--color-teal-strong); }
    .q-maybe .pos { border-left: 4px dashed var(--color-teal); }
    .out td { color: var(--color-muted); }
    .strong { font-weight: var(--fw-bold); }
    .tie { margin-left: 2px; color: var(--color-warning); font-weight: var(--fw-bold); cursor: help; }
    .group__player { display: flex; align-items: center; gap: var(--space-2); min-width: 0;
      a { color: var(--color-ink); text-decoration: none; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 22ch; }
      a:hover { text-decoration: underline; } }
    .group__name { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; min-width: 0; }
    .group__tags { display: flex; flex-wrap: wrap; gap: 4px; }
    .tag { font-size: 10px; }
    .group__legend { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-1) var(--space-2); margin: var(--space-2) 0 0; font-size: var(--fs-xs); }
    .key { display: inline-block; width: 4px; height: 14px; background: var(--color-teal-strong); }
    .key--maybe { background: none; border-left: 4px dashed var(--color-teal); }
  `,
})
export class GroupCard {
  readonly group = input.required<TournamentGroup>();
  /** El formato desempata por diferencia de carambolas: se muestra la columna Dif. */
  readonly showDiff = input(false);
  protected readonly dec = formatDecimal;
  protected readonly signed = signedNumber;
  protected readonly rows = computed(() => this.group().standings ?? []);
  protected readonly hasQualifiers = computed(() => this.rows().some((r) => r.qualification));
  protected readonly hasObservations = computed(() => this.rows().some((r) => r.observation));

  protected rowClass(r: StandingRow): string {
    if (!r.eligible) return 'out';
    if (!r.qualification) return '';
    return r.qualificationConfirmed ? 'q-ok' : 'q-maybe';
  }
}
