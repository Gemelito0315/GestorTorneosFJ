/** Emparejamiento por índices (0..n-1): `a` juega como jugador A y `b` como B. */
export interface Pairing {
  a: number;
  b: number;
}

export interface RoundRobinRound {
  /** 1, 2, 3… (con ida y vuelta, la vuelta continúa la numeración). */
  round: number;
  leg: 1 | 2;
  pairings: Pairing[];
  /** Índice del jugador que descansa en esta jornada (número impar de jugadores). */
  resting: number | null;
}

/**
 * Todos contra todos por el método del círculo (tablas de Berger):
 *  - cada pareja juega exactamente UNA vez por vuelta;
 *  - nadie juega dos veces en la misma jornada;
 *  - con número impar, cada jornada descansa un jugador distinto.
 * Con ida y vuelta, la segunda vuelta repite las jornadas invirtiendo A y B.
 */
export function roundRobin(playerCount: number, legs: 1 | 2 = 1): RoundRobinRound[] {
  if (playerCount < 2) return [];
  const BYE = -1;
  const slots = Array.from({ length: playerCount }, (_, i) => i);
  if (playerCount % 2 === 1) slots.push(BYE);
  const n = slots.length;
  const firstLeg: RoundRobinRound[] = [];

  for (let r = 0; r < n - 1; r++) {
    const pairings: Pairing[] = [];
    let resting: number | null = null;
    for (let i = 0; i < n / 2; i++) {
      const x = slots[i];
      const y = slots[n - 1 - i];
      if (x === BYE || y === BYE) {
        resting = x === BYE ? y : x;
        continue;
      }
      // Alterna A/B para que nadie sea siempre "A" (el fijo alterna por jornada)
      pairings.push(i === 0 && r % 2 === 1 ? { a: y, b: x } : { a: x, b: y });
    }
    firstLeg.push({ round: r + 1, leg: 1, pairings, resting });
    // Rotación: el primero queda fijo, el resto gira una posición
    slots.splice(1, 0, slots.pop()!);
  }

  if (legs === 1) return firstLeg;
  const secondLeg = firstLeg.map((round) => ({
    round: round.round + firstLeg.length,
    leg: 2 as const,
    pairings: round.pairings.map(({ a, b }) => ({ a: b, b: a })),
    resting: round.resting,
  }));
  return [...firstLeg, ...secondLeg];
}

/** Partidas de un todos contra todos: n·(n−1)/2 por vuelta. */
export function roundRobinMatchCount(playerCount: number, legs: 1 | 2 = 1): number {
  return ((playerCount * (playerCount - 1)) / 2) * legs;
}
