/**
 * Categorías de jugador y distancias por categoría (hándicap). TypeScript puro, sin Nest ni Prisma.
 *
 * - Categorías de menor a mayor: Especial, Tercera, Segunda, Segunda Ascenso, Primera, Élite.
 * - En un torneo con hándicap la distancia de cada inscrito SIEMPRE sale de su categoría y de la
 *   tabla del torneo (`Tournament.categoryDistances`); no hay distancias puestas a mano.
 */

export const PLAYER_CATEGORIES = ['ESPECIAL', 'TERCERA', 'SEGUNDA', 'SEGUNDA_ASCENSO', 'PRIMERA', 'ELITE'] as const;
export type PlayerCategory = (typeof PLAYER_CATEGORIES)[number];

export const CATEGORY_LABELS: Record<PlayerCategory, string> = {
  ESPECIAL: 'Especial',
  TERCERA: 'Tercera',
  SEGUNDA: 'Segunda',
  SEGUNDA_ASCENSO: 'Segunda Ascenso',
  PRIMERA: 'Primera',
  ELITE: 'Élite',
};

export type CategoryDistances = Record<PlayerCategory, number>;

/** Tabla por defecto: Especial 18 y +2 por categoría hasta Élite 28. */
export const DEFAULT_CATEGORY_DISTANCES: CategoryDistances = {
  ESPECIAL: 18,
  TERCERA: 20,
  SEGUNDA: 22,
  SEGUNDA_ASCENSO: 24,
  PRIMERA: 26,
  ELITE: 28,
};

export const MIN_DISTANCE = 1;
export const MAX_DISTANCE = 200;

export const isPlayerCategory = (v: unknown): v is PlayerCategory =>
  typeof v === 'string' && (PLAYER_CATEGORIES as readonly string[]).includes(v);

/** Lee la tabla guardada (Json); lo que falte o no sea válido toma el valor por defecto. */
export function readCategoryDistances(raw: unknown): CategoryDistances {
  const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const out = { ...DEFAULT_CATEGORY_DISTANCES };
  for (const c of PLAYER_CATEGORIES) {
    const v = src[c];
    if (Number.isInteger(v) && (v as number) >= MIN_DISTANCE && (v as number) <= MAX_DISTANCE) out[c] = v as number;
  }
  return out;
}

/** Problemas de una tabla de distancias (vacío = válida). Debe traer las 6 categorías con enteros 1–200. */
export function categoryDistancesProblems(table: Record<string, unknown>): string[] {
  const problems: string[] = [];
  for (const key of Object.keys(table)) {
    if (!isPlayerCategory(key)) problems.push(`"${key}" no es una categoría.`);
  }
  for (const c of PLAYER_CATEGORIES) {
    const v = table[c];
    if (!Number.isInteger(v) || (v as number) < MIN_DISTANCE || (v as number) > MAX_DISTANCE) {
      problems.push(`La distancia de ${CATEGORY_LABELS[c]} debe ser un número entero entre ${MIN_DISTANCE} y ${MAX_DISTANCE}.`);
    }
  }
  return problems;
}

/** Distancia de una categoría en el torneo. */
export const distanceForCategory = (table: CategoryDistances, category: PlayerCategory) => table[category];
