import { randomInt } from 'node:crypto';

/** Generador de números en [0, 1). Se inyecta para que los tests sean deterministas. */
export type Rng = () => number;

/** Aleatorio criptográficamente seguro (sorteos justos de grupos/cuadros). */
export const secureRng: Rng = () => randomInt(0, 2 ** 32) / 2 ** 32;

/** Generador determinista para tests (mulberry32). */
export function seededRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Mezcla Fisher–Yates (devuelve una copia). */
export function shuffle<T>(items: readonly T[], rng: Rng): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}
