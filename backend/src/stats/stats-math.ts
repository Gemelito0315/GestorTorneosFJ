/**
 * Cuentas puras sobre los agregados que devuelve SQL (sin Nest ni Prisma). El promedio se redondea
 * igual que en las tablas de posiciones (3 decimales) para que los números coincidan.
 */

/** Lo que devuelve AGGREGATE_COLUMNS. */
export interface Totals {
  played: number;
  won: number;
  drawn: number;
  lost: number;
  playedWithStats: number;
  caroms: number;
  caromsAgainst: number;
  innings: number;
  highRun: number;
}

export interface StatLine extends Totals {
  /** Carambolas ÷ entradas, 3 decimales (0 sin entradas). */
  average: number;
  /** % de partidas ganadas sobre jugadas, 1 decimal (0 sin partidas). */
  winRate: number;
}

export const emptyTotals = (): Totals => ({
  played: 0, won: 0, drawn: 0, lost: 0, playedWithStats: 0, caroms: 0, caromsAgainst: 0, innings: 0, highRun: 0,
});

/** Mismo redondeo que computeStats() de standings.ts. */
export const average = (caroms: number, innings: number) =>
  innings > 0 ? Math.round((caroms / innings) * 1000) / 1000 : 0;

export const winRate = (won: number, played: number) => (played > 0 ? Math.round((won / played) * 1000) / 10 : 0);

export function sumTotals(list: readonly Totals[]): Totals {
  const t = emptyTotals();
  for (const x of list) {
    t.played += x.played;
    t.won += x.won;
    t.drawn += x.drawn;
    t.lost += x.lost;
    t.playedWithStats += x.playedWithStats;
    t.caroms += x.caroms;
    t.caromsAgainst += x.caromsAgainst;
    t.innings += x.innings;
    t.highRun = Math.max(t.highRun, x.highRun);
  }
  return t;
}

export function toStatLine(t: Totals): StatLine {
  return { ...t, average: average(t.caroms, t.innings), winRate: winRate(t.won, t.played) };
}

/** Partida candidata a "mejor promedio particular" / "mayor serie". */
export interface MatchMark {
  matchId: number;
  caroms: number;
  innings: number;
  highRun: number;
  playedAt: Date | null;
}

const time = (d: Date | null) => (d ? d.getTime() : -Infinity);

/**
 * Mejor promedio particular: promedio exacto (sin redondear, comparando fracciones), luego más
 * carambolas, luego la más reciente. Mismo orden que BEST_MATCH_ORDER en SQL.
 */
export function compareBestMatch(a: MatchMark, b: MatchMark): number {
  return (
    b.caroms * a.innings - a.caroms * b.innings ||
    b.caroms - a.caroms ||
    time(b.playedAt) - time(a.playedAt) ||
    b.matchId - a.matchId
  );
}

/** Mayor serie: la serie, luego la más reciente. Mismo orden que HIGH_RUN_ORDER en SQL. */
export function compareHighRun(a: MatchMark, b: MatchMark): number {
  return b.highRun - a.highRun || time(b.playedAt) - time(a.playedAt) || b.matchId - a.matchId;
}

export function best<T>(list: readonly T[], compare: (a: T, b: T) => number): T | null {
  return list.length ? [...list].sort(compare)[0] : null;
}
