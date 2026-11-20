import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { CategoryDistances, PlayerCategory } from '../../core/api/api.types';

/** Categorías de menor a mayor (igual que `engine/categories.ts` del backend). */
export const PLAYER_CATEGORIES: readonly PlayerCategory[] = ['ESPECIAL', 'TERCERA', 'SEGUNDA', 'SEGUNDA_ASCENSO', 'PRIMERA', 'ELITE'];

export const CATEGORY_LABELS: Record<PlayerCategory, string> = {
  ESPECIAL: 'Especial',
  TERCERA: 'Tercera',
  SEGUNDA: 'Segunda',
  SEGUNDA_ASCENSO: 'Segunda Ascenso',
  PRIMERA: 'Primera',
  ELITE: 'Élite',
};

/** Tabla por defecto: Especial 18 y +2 por categoría hasta Élite 28. */
export const DEFAULT_CATEGORY_DISTANCES: CategoryDistances = {
  ESPECIAL: 18,
  TERCERA: 20,
  SEGUNDA: 22,
  SEGUNDA_ASCENSO: 24,
  PRIMERA: 26,
  ELITE: 28,
};

export const isPlayerCategory = (v: unknown): v is PlayerCategory =>
  typeof v === 'string' && (PLAYER_CATEGORIES as readonly string[]).includes(v);

export const categoryLabel = (c: PlayerCategory | null | undefined) => (c ? CATEGORY_LABELS[c] : 'Sin categoría');

/** Insignia con la categoría del jugador (no muestra nada si no tiene). */
@Component({
  selector: 'app-category-badge',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (category(); as c) {
      <span class="badge badge--info" [title]="'Categoría ' + label()">{{ label() }}@if (distance() !== null) { · {{ distance() }}}</span>
    }
  `,
})
export class CategoryBadge {
  readonly category = input<PlayerCategory | null | undefined>(null);
  /** Distancia en el torneo (con hándicap), para mostrar "Primera · 26". */
  readonly distance = input<number | null>(null);
  protected readonly label = computed(() => categoryLabel(this.category()));
}
