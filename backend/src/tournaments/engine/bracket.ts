/**
 * Cuadros de eliminación directa con byes.
 * Trabajan con "referencias" genéricas (T) para servir tanto con jugadores concretos
 * como con lugares "por definir" (1º Grupo A, Clasificado nº3…).
 */

export function nextPowerOfTwo(n: number): number {
  let size = 1;
  while (size < n) size *= 2;
  return size;
}

export const isPowerOfTwo = (n: number) => n >= 1 && (n & (n - 1)) === 0;

/**
 * Orden estándar de siembras por línea del cuadro. Tamaño 8 → [1,8,4,5,2,7,3,6]:
 * el 1 y el 2 solo se cruzan en la final, el 1 juega contra el más débil, etc.
 */
export function seedOrder(size: number): number[] {
  let order = [1];
  while (order.length < size) {
    const total = order.length * 2 + 1;
    order = order.flatMap((seed) => [seed, total - seed]);
  }
  return order;
}

/** Nombre de una ronda según cuántos jugadores quedan en ella. */
export function knockoutRoundName(playersInRound: number): string {
  switch (playersInRound) {
    case 2: return 'Final';
    case 4: return 'Semifinal';
    case 8: return 'Cuartos de final';
    case 16: return 'Octavos de final';
    case 32: return 'Dieciseisavos de final';
    default: return `Ronda de ${playersInRound}`;
  }
}

/** Qué ocupa un lado de una partida del cuadro. */
export type BracketFeed<T> =
  | { kind: 'ENTRANT'; entrant: T } // jugador o lugar "por definir" que entra directo
  | { kind: 'WINNER'; matchKey: string }
  | { kind: 'LOSER'; matchKey: string };

export interface BracketMatch<T> {
  key: string;
  /** 1 = primera ronda jugada. */
  round: number;
  roundName: string;
  /** Posición dentro de la ronda (0..), de arriba hacia abajo. */
  position: number;
  a: BracketFeed<T>;
  b: BracketFeed<T>;
  isThirdPlace: boolean;
}

export interface Bracket<T> {
  /** Tamaño del cuadro (potencia de 2). */
  size: number;
  rounds: number;
  byes: number;
  matches: BracketMatch<T>[];
}

/**
 * Construye el cuadro a partir de las líneas (de arriba hacia abajo); `null` = bye.
 * - No se crean partidas contra un bye: ese jugador aparece directamente en la ronda siguiente.
 * - Partido por el tercer puesto opcional (perdedores de las semifinales).
 */
export function buildBracketFromLines<T>(
  lines: readonly (T | null)[],
  options: { thirdPlaceMatch?: boolean } = {},
): Bracket<T> {
  const size = lines.length;
  if (!isPowerOfTwo(size) || size < 2) throw new Error(`Tamaño de cuadro inválido: ${size}`);
  const rounds = Math.log2(size);
  const matches: BracketMatch<T>[] = [];
  let byes = 0;

  // Cada elemento de `feeds` es lo que llega a una línea de la ronda actual
  let feeds: (BracketFeed<T> | null)[] = lines.map((e) => (e === null ? null : { kind: 'ENTRANT', entrant: e }));

  for (let round = 1; round <= rounds; round++) {
    const next: (BracketFeed<T> | null)[] = [];
    const playersInRound = size / 2 ** (round - 1);
    let position = 0;
    for (let i = 0; i < feeds.length; i += 2) {
      const a = feeds[i];
      const b = feeds[i + 1];
      if (a && b) {
        const key = `R${round}-${position + 1}`;
        matches.push({
          key,
          round,
          roundName: knockoutRoundName(playersInRound),
          position: position++,
          a,
          b,
          isThirdPlace: false,
        });
        next.push({ kind: 'WINNER', matchKey: key });
      } else {
        if (round === 1 && (a || b)) byes++;
        next.push(a ?? b ?? null); // pasa directo (bye) o queda vacío
      }
    }
    feeds = next;
  }

  if (options.thirdPlaceMatch && size >= 4) {
    const semis = matches.filter((m) => m.roundName === 'Semifinal');
    if (semis.length === 2) {
      matches.push({
        key: 'TP',
        round: rounds,
        roundName: 'Tercer puesto',
        position: 1,
        a: { kind: 'LOSER', matchKey: semis[0].key },
        b: { kind: 'LOSER', matchKey: semis[1].key },
        isThirdPlace: true,
      });
    }
  }

  // Rondas numeradas desde la primera que realmente se juega
  const firstPlayed = Math.min(...matches.map((m) => m.round));
  for (const m of matches) m.round = m.round - firstPlayed + 1;
  return { size, rounds: rounds - firstPlayed + 1, byes, matches };
}

/**
 * Cuadro sembrado: `ranked[0]` es el 1º sembrado. Los mejores sembrados reciben los byes.
 * 6 jugadores → cuadro de 8: el 1º y el 2º pasan directo a semifinales.
 */
export function buildSeededBracket<T>(
  ranked: readonly T[],
  options: { thirdPlaceMatch?: boolean } = {},
): Bracket<T> {
  if (ranked.length < 2) throw new Error('Se necesitan al menos 2 jugadores para un cuadro');
  const size = nextPowerOfTwo(ranked.length);
  const lines = seedOrder(size).map((seed) => ranked[seed - 1] ?? null);
  return buildBracketFromLines(lines, options);
}

/**
 * Líneas del cruce clásico para G grupos con 2 clasificados (G par):
 * grupos emparejados (A,B), (C,D)…; mitad superior 1A-2B, 1C-2D…; mitad inferior 1B-2A, 1D-2C…
 * El 1º y el 2º de un mismo grupo quedan en mitades opuestas (solo se cruzan en la final).
 */
export function groupCrossLines(groupCount: number): { group: number; position: 1 | 2 }[] {
  const top: { group: number; position: 1 | 2 }[] = [];
  const bottom: { group: number; position: 1 | 2 }[] = [];
  for (let g = 0; g < groupCount; g += 2) {
    top.push({ group: g, position: 1 }, { group: g + 1, position: 2 });
    bottom.push({ group: g + 1, position: 1 }, { group: g, position: 2 });
  }
  return [...top, ...bottom];
}

/** Partidas de un cuadro: E−1, más el tercer puesto si se juega. */
export function knockoutMatchCount(entrants: number, thirdPlaceMatch: boolean): number {
  if (entrants < 2) return 0;
  return entrants - 1 + (thirdPlaceMatch && entrants >= 4 ? 1 : 0);
}
