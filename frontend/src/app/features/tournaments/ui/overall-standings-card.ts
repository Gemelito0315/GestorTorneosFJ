import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { OverallStandingRow } from '../../../core/api/api.types';
import { PlayerAvatar } from '../../../shared/player-avatar/player-avatar';
import { formatDecimal, signedNumber } from '../../matches/match-format';
import { ObservationTag } from './observation-tag';

/**
 * Tabla general de la fase de grupos: todos los jugadores en una sola tabla, ordenados por los
 * criterios de desempate del formato (sin enfrentamiento directo, con puntos totales). Es
 * informativa: quién clasifica y con qué siembra lo decide primero la posición en el grupo.
 * Celular (< 768 px): # · Jugador · Prom. gral · Pts con table-layout fijo (sin scroll; el nombre se
 * recorta con "…"; Serie y el resto de columnas quedan en las tablas de grupo y en pantallas anchas).
 * La siembra (#k) solo se muestra cuando la fase siguiente es un cuadro por ranking (RANKED).
 * Mismas columnas que GroupCard (las de las planillas), más el grupo y la OBSERVACIÓN (en el
 * celular, debajo del nombre junto al grupo).
 */
@Component({
  selector: 'app-overall-standings-card',
  imports: [RouterLink, PlayerAvatar, ObservationTag],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="overall solid" aria-label="Tabla general de clasificación">
      <header class="overall__head">
        <div class="overall__titles">
          <h3>Tabla general de clasificación</h3>
          <p class="text-muted overall__subtitle">
            {{ rows().length }} jugadores · Orden: {{ criteria() }}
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
              <th scope="col" class="numeric col-pos" title="Posición general">#</th>
              <th scope="col">Jugador</th>
              <th scope="col" class="md">Grupo</th>
              <th scope="col" class="numeric md" title="Partidas jugadas">PJ</th>
              <th scope="col" class="numeric md" title="Ganadas">PG</th>
              <th scope="col" class="numeric md" title="Empatadas">PE</th>
              <th scope="col" class="numeric md" title="Perdidas">PP</th>
              <th scope="col" class="numeric md" title="Mayor serie">Serie</th>
              <th scope="col" class="numeric md" title="Entrada en que hizo la mayor serie (la primera vez)">Ent. serie</th>
              <th scope="col" class="numeric md" title="Carambolas">Car.</th>
              <th scope="col" class="numeric md" title="Entradas">Ent.</th>
              <th scope="col" class="numeric md" title="Promedio particular: el mejor de una sola partida">Prom. part.</th>
              <th scope="col" class="numeric col-prom" title="Promedio general (carambolas ÷ entradas)">Prom. gral</th>
              @if (showDiff()) {
                <th scope="col" class="numeric md" title="Diferencia de carambolas (a favor − en contra)">Dif.</th>
              }
              <th scope="col" class="numeric col-pts" title="Puntos">Pts</th>
              @if (hasObservations()) {
                <th scope="col" class="md" title="Qué le toca en la eliminación">Observación</th>
              }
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
                      <span class="badge badge--info tag" title="Clasificado nº {{ r.seed }} (siembra del cuadro)">#{{ r.seed }}</span>
                    }
                  </span>
                  <span class="overall__group-sm text-muted">
                    {{ r.groupName }} · {{ r.groupPosition }}º
                    @if (r.observation) {
                      <app-observation-tag [text]="r.observation" />
                    }
                  </span>
                </td>
                <td class="md">
                  <span class="badge badge--neutral group-tag">{{ r.groupName }} ({{ r.groupPosition }}º)</span>
                </td>
                <td class="numeric md">{{ r.played }}</td>
                <td class="numeric md">{{ r.won }}</td>
                <td class="numeric md">{{ r.drawn }}</td>
                <td class="numeric md">{{ r.lost }}</td>
                <td class="numeric md">{{ r.highRun || '–' }}</td>
                <td class="numeric md">{{ r.highRunInning ?? '–' }}</td>
                <td class="numeric md">{{ r.caromsFor }}</td>
                <td class="numeric md">{{ r.innings }}</td>
                <td class="numeric md">{{ r.innings ? dec(r.bestMatchAverage) : '–' }}</td>
                <td class="numeric strong-prom">{{ r.innings ? dec(r.average) : '–' }}</td>
                @if (showDiff()) {
                  <td class="numeric md">{{ signed(r.caromDiff) }}</td>
                }
                <td class="numeric strong">{{ r.points }}</td>
                @if (hasObservations()) {
                  <td class="md">@if (r.observation) {<app-observation-tag [text]="r.observation" />}</td>
                }
              </tr>
            }
          </tbody>
        </table>
      </div>

      <footer class="overall__foot text-muted">
        <span class="legend"><span class="key key--ok" aria-hidden="true"></span> Clasificado al cuadro final</span>
        <span class="legend"><span class="key key--maybe" aria-hidden="true"></span> En zona de clasificación (provisional)</span>
        @if (hasSeeds()) {
          <span class="overall__rule-note">#k = siembra del cuadro: primero los 1º de grupo, luego los 2º…</span>
        }
      </footer>
    </section>
  `,
  styles: `
    .overall { border-radius: var(--radius-lg); padding: var(--space-3); min-width: 0; margin-bottom: var(--space-5); }
    @media (min-width: 768px) { .overall { padding: var(--space-4); } }
    .overall__head .badge { white-space: nowrap; flex-shrink: 0; }
    .overall__head { display: flex; align-items: flex-start; justify-content: space-between; gap: var(--space-3); margin-bottom: var(--space-3);
      h3 { margin: 0; font-size: var(--fs-lg); } }
    .overall__subtitle { font-size: var(--fs-xs); margin: var(--space-1) 0 0; }
    .overall__scroll { overflow-x: auto; }
    .overall__table { width: 100%; border-collapse: collapse; font-size: var(--fs-sm);
      th { font-size: var(--fs-xs); color: var(--color-muted); text-align: left; font-weight: var(--fw-semibold); padding: var(--space-1) 6px; line-height: 1.15; vertical-align: bottom; }
      th.numeric { white-space: normal; }
      td { padding: 8px 4px; border-top: 1px solid var(--color-border); }
      .numeric { text-align: right; white-space: nowrap; }
      .md { display: none; } }
    @media (min-width: 768px) { .overall__table .md { display: table-cell; } }
    /* Celular: # · Jugador · Prom. gral · Pts con anchos fijos; el nombre se recorta y nunca hay scroll */
    @media (max-width: 767.98px) {
      .overall__table { table-layout: fixed; }
      .col-pos { width: 36px; } .col-prom { width: 52px; } .col-pts { width: 34px; }
      .overall__player a { max-width: none; min-width: 0; flex: 0 1 auto; }
      .overall__group-sm { margin-left: 0; }
    }
    .pos { border-left: 4px solid transparent; width: 4ch; font-weight: var(--fw-semibold); }
    .q-ok .pos { border-left-color: var(--color-teal-strong); }
    .q-maybe .pos { border-left: 4px dashed var(--color-teal); }
    .out td { color: var(--color-muted); }
    .strong { font-weight: var(--fw-bold); color: var(--color-ink); }
    .strong-prom { font-weight: var(--fw-semibold); color: var(--color-ink-soft); }
    .tie { margin-left: 2px; color: var(--color-warning); font-weight: var(--fw-bold); cursor: help; }
    .group-tag { font-size: 11px; white-space: nowrap; }
    .overall__group-sm { display: flex; flex-wrap: wrap; align-items: center; gap: 2px var(--space-1); margin: 2px 0 0 32px; font-size: var(--fs-xs); }
    @media (min-width: 768px) { .overall__group-sm { display: none; } }
    .overall__player { display: flex; align-items: center; gap: var(--space-2); min-width: 0;
      a { color: var(--color-ink); text-decoration: none; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 14ch; }
      app-player-avatar { flex-shrink: 0; }
      @media (min-width: 768px) { a { max-width: 24ch; } }
      a:hover { text-decoration: underline; } }
    .tag { font-size: 10px; flex-shrink: 0; }
    .overall__foot { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-3); margin-top: var(--space-3); font-size: var(--fs-xs); }
    .overall__rule-note { margin-left: auto; font-style: italic; }
    .legend { display: inline-flex; align-items: center; gap: var(--space-1); }
    .key { display: inline-block; width: 12px; height: 12px; border-radius: 2px; vertical-align: middle; }
    .key--ok { background: var(--color-teal-strong); }
    .key--maybe { border: 2px dashed var(--color-teal); }
  `,
})
export class OverallStandingsCard {
  readonly rows = input.required<OverallStandingRow[]>();
  readonly complete = input(false);
  /** Criterios del formato, ya en texto ("Puntos › Promedio general › …"). */
  readonly criteria = input('');
  /** El formato desempata por diferencia de carambolas: se muestra la columna Dif. */
  readonly showDiff = input(false);

  protected readonly hasSeeds = computed(() => this.rows().some((r) => r.seed !== null));
  protected readonly hasObservations = computed(() => this.rows().some((r) => r.observation));

  protected readonly dec = formatDecimal;
  protected readonly signed = signedNumber;

  protected rowClass(r: OverallStandingRow): string {
    if (!r.eligible) return 'out';
    if (r.qualificationConfirmed) return 'q-ok';
    if (r.qualification) return 'q-maybe';
    return 'out';
  }
}

