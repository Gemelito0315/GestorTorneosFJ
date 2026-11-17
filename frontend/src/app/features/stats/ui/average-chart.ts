import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { formatDecimal } from '../../matches/match-format';
import { formatDate } from '../../tournaments/tournament-labels';
import type { AveragePoint } from '../stats-api';

const W = 320;
const H = 168;
const PAD = { top: 20, right: 16, bottom: 28, left: 40 };

/**
 * Evolución del promedio por torneo (una sola serie, del más antiguo al más reciente).
 * SVG propio, sin librerías. Una sola serie → sin leyenda (el título la nombra). Marcadores
 * enfocables con tooltip al pasar el mouse / tocar / tabular, y una tabla equivalente oculta
 * para lectores de pantalla. Solo se rotula el último valor (no un número en cada punto).
 */
@Component({
  selector: 'app-average-chart',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <figure class="chart">
      <div class="chart__plot">
        <svg [attr.viewBox]="'0 0 ' + width + ' ' + height" role="img" [attr.aria-label]="summary()">
          @for (t of ticks(); track t.value) {
            <line class="chart__grid" [attr.x1]="pad.left" [attr.x2]="width - pad.right" [attr.y1]="t.y" [attr.y2]="t.y" />
            <text class="chart__tick" [attr.x]="pad.left - 6" [attr.y]="t.y + 4" text-anchor="end">{{ t.label }}</text>
          }
          @if (points().length > 1) {
            <polyline class="chart__line" [attr.points]="polyline()" />
          }
          @for (p of points(); track p.tournamentId; let i = $index, last = $last) {
            <circle
              class="chart__dot"
              [class.is-active]="active() === i"
              [attr.cx]="p.x"
              [attr.cy]="p.y"
              r="5"
              tabindex="0"
              [attr.aria-label]="p.name + ': ' + p.label"
              (mouseenter)="active.set(i)"
              (mouseleave)="active.set(null)"
              (focus)="active.set(i)"
              (blur)="active.set(null)"
              (click)="active.set(i)"
            />
            @if (last) {
              <text class="chart__value" [attr.x]="p.x" [attr.y]="p.y - 10" [attr.text-anchor]="points().length > 1 ? 'end' : 'middle'">{{ p.label }}</text>
            }
          }
          @if (points().length) {
            <text class="chart__tick" [attr.x]="pad.left" [attr.y]="height - 8">{{ firstYear() }}</text>
            @if (lastYear() !== firstYear()) {
              <text class="chart__tick" [attr.x]="width - pad.right" [attr.y]="height - 8" text-anchor="end">{{ lastYear() }}</text>
            }
          }
        </svg>
        @if (tooltip(); as tip) {
          <div class="chart__tooltip" [class.chart__tooltip--below]="tip.below" [style.left.%]="tip.left" [style.top.%]="tip.top" role="status">
            <strong>{{ tip.name }}</strong>
            <span class="numeric">Promedio {{ tip.label }}</span>
            <span class="text-muted">{{ tip.date }} · {{ tip.innings }} entradas</span>
          </div>
        }
      </div>
      <!-- Una <table> no respeta el width: 1px de .visually-hidden: se oculta su contenedor -->
      <div class="visually-hidden">
      <table>
        <caption>Promedio general por torneo</caption>
        <thead><tr><th>Torneo</th><th>Fecha</th><th>Promedio</th></tr></thead>
        <tbody>
          @for (p of data(); track p.tournamentId) {
            <tr><td>{{ p.name }}</td><td>{{ fmtDate(p.startDate) }}</td><td>{{ fmt(p.average) }}</td></tr>
          }
        </tbody>
      </table>
      </div>
    </figure>
  `,
  styles: `
    /* El SVG escala con el ancho: se limita para que el texto no crezca de más en escritorio */
    .chart { margin: 0; max-width: 640px; }
    .chart__plot { position: relative; }
    svg { display: block; width: 100%; height: auto; overflow: visible; }
    .chart__grid { stroke: var(--color-border); stroke-width: 1; }
    .chart__tick { fill: var(--color-muted); font: 10px var(--font-body); font-variant-numeric: tabular-nums; }
    .chart__value { fill: var(--color-ink); font: var(--fw-semibold) 11px var(--font-body); font-variant-numeric: tabular-nums; }
    .chart__line { fill: none; stroke: var(--color-teal-strong); stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; }
    .chart__dot {
      fill: var(--color-teal-strong);
      stroke: var(--color-surface);
      stroke-width: 2;
      cursor: pointer;
      outline: none;
      &.is-active, &:focus-visible { r: 7; stroke: var(--color-ink); }
    }
    .chart__tooltip {
      position: absolute;
      transform: translate(-50%, calc(-100% - 12px));
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 140px;
      max-width: 200px;
      padding: var(--space-2) var(--space-3);
      border-radius: var(--radius-md);
      background: var(--color-surface);
      border: 1px solid var(--color-border);
      box-shadow: var(--shadow-md);
      font-size: var(--fs-xs);
      pointer-events: none;
      z-index: 1;
    }
    .chart__tooltip--below { transform: translate(-50%, 14px); }
  `,
})
export class AverageChart {
  readonly data = input.required<AveragePoint[]>();

  protected readonly width = W;
  protected readonly height = H;
  protected readonly pad = PAD;
  protected readonly active = signal<number | null>(null);
  protected readonly fmt = formatDecimal;
  protected readonly fmtDate = formatDate;

  /** Escala 0 → máximo redondeado hacia arriba (en billar el 0 es una referencia honesta). */
  private readonly max = computed(() => {
    const top = Math.max(0.5, ...this.data().map((p) => p.average));
    return Math.ceil(top * 4) / 4;
  });

  protected readonly points = computed(() => {
    const list = this.data();
    const plotW = W - PAD.left - PAD.right;
    const plotH = H - PAD.top - PAD.bottom;
    return list.map((p, i) => ({
      ...p,
      x: list.length === 1 ? PAD.left + plotW / 2 : PAD.left + (plotW * i) / (list.length - 1),
      y: PAD.top + plotH * (1 - p.average / this.max()),
      label: formatDecimal(p.average),
    }));
  });

  protected readonly polyline = computed(() => this.points().map((p) => `${p.x},${p.y}`).join(' '));

  protected readonly ticks = computed(() => {
    const plotH = H - PAD.top - PAD.bottom;
    return [0, 0.5, 1].map((f) => {
      const value = this.max() * f;
      return { value, y: PAD.top + plotH * (1 - f), label: value.toLocaleString('es-CO', { maximumFractionDigits: 2 }) };
    });
  });

  protected readonly firstYear = computed(() => this.data()[0]?.startDate.slice(0, 4) ?? '');
  protected readonly lastYear = computed(() => this.data().at(-1)?.startDate.slice(0, 4) ?? '');

  protected readonly tooltip = computed(() => {
    const i = this.active();
    const p = i === null ? null : this.points()[i];
    if (!p) return null;
    return {
      name: p.name,
      label: p.label,
      date: formatDate(p.startDate),
      innings: p.innings,
      left: Math.min(80, Math.max(20, (p.x / W) * 100)),
      top: (p.y / H) * 100,
      /** Punto en la mitad de arriba: el tooltip va debajo para no salirse del gráfico. */
      below: p.y < H / 2,
    };
  });

  protected readonly summary = computed(() => {
    const d = this.data();
    if (!d.length) return 'Sin datos de promedio';
    return `Promedio por torneo: de ${formatDecimal(d[0].average)} en ${d[0].name} a ${formatDecimal(d.at(-1)!.average)} en ${d.at(-1)!.name}`;
  });
}
