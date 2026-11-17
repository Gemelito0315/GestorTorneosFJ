import type { GroupSizingMode } from './config.types.js';
import { type Rng, shuffle } from './random.js';

/** Nombre del grupo n (0 → "A", 25 → "Z", 26 → "AA"). */
export function groupLetter(index: number): string {
  let name = '';
  let n = index;
  do {
    name = String.fromCharCode(65 + (n % 26)) + name;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return name;
}

/**
 * Cantidad y tamaño de los grupos. Los tamaños difieren como máximo en 1
 * y los grupos más grandes van primero: 18 jugadores, 4 por grupo → [4,4,4,3,3].
 */
export function groupLayout(
  playerCount: number,
  sizing: { mode: GroupSizingMode; value: number },
): { groupCount: number; sizes: number[] } {
  const groupCount =
    sizing.mode === 'GROUP_COUNT' ? sizing.value : Math.ceil(playerCount / sizing.value);
  if (groupCount < 1 || playerCount < 1) return { groupCount: 0, sizes: [] };
  const base = Math.floor(playerCount / groupCount);
  const extra = playerCount % groupCount;
  return {
    groupCount,
    sizes: Array.from({ length: groupCount }, (_, i) => base + (i < extra ? 1 : 0)),
  };
}

export interface SeedableEntrant {
  seed: number | null;
}

/**
 * Orden de entrada: primero los sembrados (1, 2, 3…), después los no sembrados al azar.
 * Sin ninguna siembra, el orden es totalmente al azar.
 */
export function orderBySeed<T extends SeedableEntrant>(entrants: readonly T[], rng: Rng): T[] {
  const seeded = entrants
    .filter((e) => e.seed !== null)
    .sort((x, y) => (x.seed as number) - (y.seed as number));
  const unseeded = shuffle(
    entrants.filter((e) => e.seed === null),
    rng,
  );
  return [...seeded, ...unseeded];
}

/**
 * Reparto en serpiente (A B C D D C B A A B…) respetando los tamaños de `groupLayout`:
 * los cabezas de serie quedan en grupos distintos y los grupos quedan equilibrados.
 * `ordered` ya debe venir ordenado (orderBySeed).
 */
export function snakeDistribute<T>(ordered: readonly T[], sizes: readonly number[]): T[][] {
  const groups: T[][] = sizes.map(() => []);
  const g = sizes.length;
  let index = 0;
  for (let row = 0; index < ordered.length; row++) {
    const forward = row % 2 === 0;
    for (let k = 0; k < g && index < ordered.length; k++) {
      const target = forward ? k : g - 1 - k;
      if (groups[target].length < sizes[target]) groups[target].push(ordered[index++]);
    }
  }
  return groups;
}
