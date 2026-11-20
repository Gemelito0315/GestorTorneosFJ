import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import type { CategoryDistances, PlayerCategory } from '../../../core/api/api.types';
import {
  CATEGORY_LABELS,
  DEFAULT_CATEGORY_DISTANCES,
  PLAYER_CATEGORIES,
} from '../../../shared/player-category/player-category';

export const MIN_DISTANCE = 1;
export const MAX_DISTANCE = 200;

/** ¿Las 6 distancias son enteros entre 1 y 200? */
export function validDistances(table: CategoryDistances): boolean {
  return PLAYER_CATEGORIES.every((c) => Number.isInteger(table[c]) && table[c] >= MIN_DISTANCE && table[c] <= MAX_DISTANCE);
}

/**
 * Tabla de distancias por categoría (hándicap): una casilla por categoría, de menor a mayor.
 * La usan el asistente (al crear) y la gestión del torneo (hasta la primera partida jugada).
 */
@Component({
  selector: 'app-category-distances-editor',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="cats" role="group" aria-label="Distancia de cada categoría">
      @for (c of categories; track c) {
        <label class="cat">
          <span class="cat__name">{{ labels[c] }}</span>
          <input
            class="form-control numeric"
            type="number"
            inputmode="numeric"
            [min]="min"
            [max]="max"
            [value]="value()[c]"
            [disabled]="disabled()"
            [attr.aria-invalid]="!ok(c)"
            (input)="set(c, $event)"
          />
        </label>
      }
    </div>
    <div class="cats__foot">
      @if (!valid()) {
        <span class="form-error" role="alert">Cada distancia debe ser un número entero entre {{ min }} y {{ max }}.</span>
      } @else {
        <span class="form-hint">La ventaja de cada partida es la diferencia entre las dos distancias.</span>
      }
      @if (!disabled() && !isDefault()) {
        <button type="button" class="btn btn--ghost btn--sm" (click)="valueChange.emit(defaults())">Usar 18–28 (por defecto)</button>
      }
    </div>
  `,
  styles: `
    .cats {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: var(--space-2) var(--space-3);
    }
    @media (min-width: 640px) {
      .cats { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    }
    .cat { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
    .cat__name { font-size: var(--fs-sm); font-weight: var(--fw-semibold); }
    .cat .form-control { min-height: 40px; }
    .cats__foot {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-2);
      margin-top: var(--space-2);
    }
  `,
})
export class CategoryDistancesEditor {
  readonly value = input.required<CategoryDistances>();
  readonly disabled = input(false);
  readonly valueChange = output<CategoryDistances>();

  protected readonly categories = PLAYER_CATEGORIES;
  protected readonly labels = CATEGORY_LABELS;
  protected readonly min = MIN_DISTANCE;
  protected readonly max = MAX_DISTANCE;
  protected readonly valid = computed(() => validDistances(this.value()));
  protected readonly isDefault = computed(() => PLAYER_CATEGORIES.every((c) => this.value()[c] === DEFAULT_CATEGORY_DISTANCES[c]));

  protected ok(c: PlayerCategory) {
    const v = this.value()[c];
    return Number.isInteger(v) && v >= MIN_DISTANCE && v <= MAX_DISTANCE;
  }

  protected set(c: PlayerCategory, event: Event) {
    const raw = (event.target as HTMLInputElement).value;
    this.valueChange.emit({ ...this.value(), [c]: raw === '' ? Number.NaN : Number(raw) });
  }

  protected defaults(): CategoryDistances {
    return { ...DEFAULT_CATEGORY_DISTANCES };
  }
}
