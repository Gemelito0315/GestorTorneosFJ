import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { formatDecimal } from '../../matches/match-format';
import type { MatchMark, StatLine } from '../stats-api';

/**
 * Tarjetas con los números principales de un jugador (2 columnas en celular, 4 desde md) y sus
 * dos mejores marcas: mejor promedio particular y mayor serie (la primera vez que la hizo, con su
 * entrada, rival y torneo). Las carambolas en contra solo se muestran acá (no en las tablas).
 */
@Component({
  selector: 'app-stat-tiles',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dl class="tiles">
      @for (t of tiles(); track t.label) {
        <div class="stat">
          <dt class="stat__label">{{ t.label }}</dt>
          <dd class="stat__value numeric">{{ t.value }}</dd>
          @if (t.hint) {
            <dd class="tile__hint text-muted numeric">{{ t.hint }}</dd>
          }
        </div>
      }
    </dl>

    @if (bestMatch() || highRunMatch()) {
      <div class="marks">
        @if (bestMatch(); as m) {
          <article class="mark stat">
            <h3 class="stat__label">Mejor promedio particular</h3>
            <p class="stat__value numeric">{{ fmt(m.average) }}</p>
            <p class="mark__detail">
              <span class="numeric">{{ m.caroms }} carambolas en {{ m.innings }} entradas</span>
              vs <a [routerLink]="['/jugadores', m.opponent.id]">{{ m.opponent.name }}</a>
            </p>
            <p class="mark__where text-muted">
              <a [routerLink]="['/torneos', m.tournament.id]">{{ m.tournament.name }}</a> · {{ m.roundName ?? m.phaseName }}
            </p>
          </article>
        }
        @if (highRunMatch(); as m) {
          <article class="mark stat">
            <h3 class="stat__label">Mayor serie</h3>
            <p class="stat__value numeric">{{ m.highRun }}</p>
            <p class="mark__detail">
              @if (m.highRunInning) {
                <span class="numeric">En la entrada {{ m.highRunInning }}</span>
              }
              vs <a [routerLink]="['/jugadores', m.opponent.id]">{{ m.opponent.name }}</a>
            </p>
            <p class="mark__where text-muted">
              <a [routerLink]="['/torneos', m.tournament.id]">{{ m.tournament.name }}</a> · {{ m.roundName ?? m.phaseName }}
            </p>
          </article>
        }
      </div>
    }
  `,
  styles: `
    @use 'tokens';
    .tiles {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: var(--space-3);
      margin: 0;
      @include tokens.up(md) { grid-template-columns: repeat(4, minmax(0, 1fr)); }
      dd { margin: 0; }
    }
    .tile__hint { font-size: var(--fs-xs); }
    .marks {
      display: grid;
      gap: var(--space-3);
      margin-top: var(--space-3);
      @include tokens.up(md) { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    }
    .mark h3 { margin: 0; font-weight: var(--fw-medium); }
    .mark p { margin: 0; }
    .mark .stat__value { margin: var(--space-1) 0; }
    .mark__detail, .mark__where { font-size: var(--fs-sm); }
    .mark a { color: var(--color-teal-strong); font-weight: var(--fw-semibold); }
  `,
})
export class StatTiles {
  readonly stats = input.required<StatLine>();
  readonly titles = input<number | null>(null);
  readonly bestMatch = input<MatchMark | null>(null);
  readonly highRunMatch = input<MatchMark | null>(null);

  protected readonly fmt = formatDecimal;

  protected readonly tiles = computed(() => {
    const s = this.stats();
    const tiles: { label: string; value: string; hint?: string }[] = [
      { label: 'Promedio general', value: formatDecimal(s.average), hint: `${s.caroms} car. / ${s.innings} ent.` },
      { label: 'Partidas jugadas', value: String(s.played), hint: `${s.won} G · ${s.drawn} E · ${s.lost} P` },
      { label: '% de victorias', value: `${s.winRate.toLocaleString('es-CO')} %` },
      { label: 'Mayor serie', value: String(s.highRun), hint: s.highRunInning ? `Entrada ${s.highRunInning}` : undefined },
      {
        label: 'Promedio particular',
        value: s.playedWithStats ? formatDecimal(s.bestMatchAverage) : '–',
        hint: s.playedWithStats ? 'Mejor de una partida' : undefined,
      },
      { label: 'Carambolas', value: s.caroms.toLocaleString('es-CO'), hint: `${s.caromsAgainst.toLocaleString('es-CO')} en contra` },
      { label: 'Entradas', value: s.innings.toLocaleString('es-CO') },
    ];
    const titles = this.titles();
    if (titles !== null) tiles.push({ label: 'Títulos', value: String(titles) });
    tiles.push({
      label: 'Con números',
      value: String(s.playedWithStats),
      hint: s.played > s.playedWithStats ? `${s.played - s.playedWithStats} por W.O. o retiro` : undefined,
    });
    return tiles;
  });
}
