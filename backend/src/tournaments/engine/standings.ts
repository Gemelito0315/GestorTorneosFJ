/**
 * Tablas de posiciones (se calculan al vuelo, nunca se guardan). Puro: sin Nest ni Prisma.
 *
 * - W.O. y retiros cuentan para PJ/PG/PP y puntos, pero NO para carambolas, entradas,
 *   promedio ni mayor serie. Los tiros de desempate y la ventaja del hándicap tampoco cuentan.
 * - Criterios de desempate en el orden configurado (POINTS siempre es el primero aunque no esté).
 *   HEAD_TO_HEAD con 3+ empatados = mini-tabla con los puntos de las partidas entre ellos.
 * - Si después de todos los criterios siguen empatados, el empate queda SIN RESOLVER hasta que un
 *   ADMIN fija el orden (StandingTiebreak). El orden por siembra/nombre es solo una referencia visual.
 * - Un jugador que se retiró durante la fase (perdió partidas por retiro) o antes de que empezara la
 *   fase siguiente va al final y no clasifica (los demás corren posiciones). Si se retira cuando la
 *   fase siguiente ya empezó, conserva su lugar y en la eliminación avanza su rival.
 */
import { type AdjustmentRound, knockoutRoundName } from './bracket.js';
import type { Points, Tiebreaker } from './config.types.js';

export type Outcome = 'NORMAL' | 'WO' | 'RETIRO';

/** Partida terminada, tal como la necesita la tabla. */
export interface StandingMatch {
  playerAId: number;
  playerBId: number;
  outcome: Outcome;
  /** null = empate (NORMAL) o sin ganador (ambos retirados / vacantes). */
  winnerId: number | null;
  caromsA: number | null;
  caromsB: number | null;
  /** Entradas de cada jugador (sin contrasalida la amarilla puede tener una menos). */
  inningsA: number | null;
  inningsB: number | null;
  highRunA: number | null;
  highRunB: number | null;
  /** Entrada de la mayor serie de cada jugador (null en resultados viejos o con serie 0). */
  highRunInningA?: number | null;
  highRunInningB?: number | null;
  /** Sets ganados en la partida (null si es partida única o W.O.). */
  setsA?: number | null;
  setsB?: number | null;
  /** Para elegir la PRIMERA vez que hizo su mayor serie: cuándo se jugó y el id (desempate estable). */
  playedAt?: Date | null;
  matchId?: number;
}

export interface StandingMember {
  playerId: number;
  name: string;
  seed: number | null;
  withdrawn: boolean;
  /**
   * Se retiró antes de que empezara la fase siguiente: aunque haya jugado todo su grupo, sale
   * de la tabla (va al final) y los demás corren posiciones. Lo calcula tournament-state.
   */
  withdrewBeforeNextPhase?: boolean;
  /** No se presentó (check-in AUSENTE): va al final y nunca clasifica. */
  absent?: boolean;
}

export interface StandingStats {
  played: number;
  won: number;
  drawn: number;
  lost: number;
  points: number;
  caromsFor: number;
  caromsAgainst: number;
  caromDiff: number;
  setsWon: number;
  setsLost: number;
  setDiff: number;
  innings: number;
  /** Partidas con números (sin W.O. ni retiros). */
  playedWithStats: number;
  /** Carambolas ÷ entradas (redondeado a 3 decimales; 0 sin entradas). */
  average: number;
  highRun: number;
  /**
   * Entrada de la mayor serie (ENT. SERIE). Si la repitió en varias partidas, la de la PRIMERA vez
   * que la hizo. null = sin serie o resultado cargado antes de que existiera el dato.
   */
  highRunInning: number | null;
  /** Mejor promedio en una sola partida (PROM. PARTICULAR), 3 decimales; 0 sin partidas con números. */
  bestMatchAverage: number;
}

export interface StandingRow extends StandingStats {
  playerId: number;
  position: number;
  /** false = se retiró durante la fase: va al final y no clasifica. */
  eligible: boolean;
  withdrawn: boolean;
  /** No se presentó (check-in AUSENTE). */
  absent: boolean;
  /** Empatado con otros después de todos los criterios y sin orden manual. */
  tieUnresolved: boolean;
  /** Empate que se resolvió con un orden fijado a mano (sorteo / partida extra). */
  tieResolvedManually: boolean;
}

export interface TieCluster {
  playerIds: number[];
  /** Posiciones que ocupan (desde, hasta). */
  from: number;
  to: number;
  /** true = un ADMIN ya fijó el orden. */
  manual: boolean;
}

export interface GroupStandings {
  rows: StandingRow[];
  /** Todas las partidas del grupo terminadas. */
  complete: boolean;
  /** Empates que ningún criterio separó (resueltos a mano o no). */
  ties: TieCluster[];
}

/** Orden manual: si el conjunto de empatados coincide exactamente, se usa este orden. */
export type ManualOrderLookup = (playerIds: readonly number[]) => number[] | null;

export const NO_MANUAL_ORDER: ManualOrderLookup = () => null;

/** Clave de un conjunto de jugadores (independiente del orden). */
export const playerSetKey = (ids: readonly number[]) => [...ids].sort((a, b) => a - b).join(',');

export function manualOrderLookup(orders: readonly (readonly number[])[]): ManualOrderLookup {
  const map = new Map<string, number[]>();
  for (const o of orders) map.set(playerSetKey(o), [...o]); // los posteriores reemplazan a los anteriores
  return (ids) => map.get(playerSetKey(ids)) ?? null;
}

/** POINTS siempre es el primer criterio aunque el formato no lo liste. */
export function rankingCriteria(tiebreakers: readonly Tiebreaker[]): Tiebreaker[] {
  return tiebreakers.includes('POINTS') ? [...tiebreakers] : ['POINTS', ...tiebreakers];
}

// ─────────────────────────── Estadísticas ───────────────────────────

export function emptyStats(): StandingStats {
  return {
    played: 0, won: 0, drawn: 0, lost: 0, points: 0,
    caromsFor: 0, caromsAgainst: 0, caromDiff: 0, setsWon: 0, setsLost: 0, setDiff: 0, innings: 0,
    playedWithStats: 0, average: 0, highRun: 0, highRunInning: null, bestMatchAverage: 0,
  };
}

export function computeStats(playerId: number, matches: readonly StandingMatch[], points: Points): StandingStats {
  const s = emptyStats();
  /** Partida donde hizo la mayor serie por primera vez (fecha, luego id). */
  let firstHighRun: { at: number; id: number } | null = null;
  /** Mejor promedio particular como fracción exacta (se redondea al final). */
  let best: Frac | null = null;
  for (const m of matches) {
    const isA = m.playerAId === playerId;
    if (!isA && m.playerBId !== playerId) continue;
    s.played++;
    if (m.winnerId === playerId) {
      s.won++;
      s.points += points.win;
    } else if (m.winnerId === null && m.outcome === 'NORMAL') {
      s.drawn++;
      s.points += points.draw;
    } else {
      s.lost++;
      // Quien sí jugó la partida (NORMAL) recibe los puntos de derrota (p. ej. 1 pto en sets);
      // quien pierde por W.O. o retiro no suma punto por no presentarse.
      if (m.outcome === 'NORMAL') s.points += points.loss;
    }
    if (m.outcome === 'NORMAL' && m.setsA !== undefined && m.setsA !== null && m.setsB !== undefined && m.setsB !== null) {
      s.setsWon += isA ? m.setsA : m.setsB;
      s.setsLost += isA ? m.setsB : m.setsA;
    }
    // Mismo criterio que playerMatchRows() ("withStats"): NORMAL, con números y con entradas propias
    const ownInnings = isA ? m.inningsA : m.inningsB;
    if (m.outcome === 'NORMAL' && m.caromsA !== null && m.caromsB !== null && ownInnings !== null && ownInnings > 0) {
      s.playedWithStats++;
      s.caromsFor += isA ? m.caromsA : m.caromsB;
      s.caromsAgainst += isA ? m.caromsB : m.caromsA;
      s.innings += ownInnings;
      const caroms = isA ? m.caromsA : m.caromsB;
      if (!best || cmpFrac({ n: caroms, d: ownInnings }, best) > 0) best = { n: caroms, d: ownInnings };
      const run = (isA ? m.highRunA : m.highRunB) ?? 0;
      if (run > 0) {
        const here = { at: m.playedAt ? m.playedAt.getTime() : Infinity, id: m.matchId ?? Infinity };
        const earlier = !firstHighRun || here.at < firstHighRun.at || (here.at === firstHighRun.at && here.id < firstHighRun.id);
        if (run > s.highRun || (run === s.highRun && earlier)) {
          s.highRun = run;
          s.highRunInning = (isA ? m.highRunInningA : m.highRunInningB) ?? null;
          firstHighRun = here;
        }
      }
    }
  }
  s.caromDiff = s.caromsFor - s.caromsAgainst;
  s.setDiff = s.setsWon - s.setsLost;
  s.average = s.innings > 0 ? Math.round((s.caromsFor / s.innings) * 1000) / 1000 : 0;
  s.bestMatchAverage = best ? Math.round((best.n / best.d) * 1000) / 1000 : 0;
  return s;
}

// ─────────────────────────── Comparación ───────────────────────────

/** Fracción para comparar sin decimales (den > 0). */
interface Frac {
  n: number;
  d: number;
}
const cmpFrac = (a: Frac, b: Frac) => a.n * b.d - b.n * a.d;

export interface RankItem {
  playerId: number;
  name: string;
  seed: number | null;
  stats: StandingStats;
}

interface RankOptions {
  /** Puntos entre los jugadores de un subconjunto (HEAD_TO_HEAD). null = criterio no aplicable. */
  headToHead: ((ids: readonly number[]) => Map<number, number>) | null;
  manual: ManualOrderLookup;
}

function criterionValue(c: Exclude<Tiebreaker, 'HEAD_TO_HEAD'>, s: StandingStats): Frac {
  switch (c) {
    case 'POINTS':
      return { n: s.points, d: 1 };
    case 'WINS':
      return { n: s.won, d: 1 };
    case 'SET_DIFFERENCE':
      return { n: s.setDiff, d: 1 };
    case 'GENERAL_AVERAGE':
      return s.innings > 0 ? { n: s.caromsFor, d: s.innings } : { n: 0, d: 1 };
    case 'HIGH_RUN':
      return { n: s.highRun, d: 1 };
    case 'CAROM_DIFFERENCE':
      return { n: s.caromDiff, d: 1 };
  }
}

/** Separa `items` en bloques ordenados (del mejor al peor); cada bloque con 2+ es un empate. */
function splitByCriteria(items: RankItem[], criteria: readonly Tiebreaker[], opts: RankOptions): RankItem[][] {
  if (items.length <= 1 || criteria.length === 0) return [items];
  const [c, ...rest] = criteria;

  let compare: (a: RankItem, b: RankItem) => number;
  if (c === 'HEAD_TO_HEAD') {
    if (!opts.headToHead) return splitByCriteria(items, rest, opts);
    const h2h = opts.headToHead(items.map((i) => i.playerId));
    compare = (a, b) => (h2h.get(b.playerId) ?? 0) - (h2h.get(a.playerId) ?? 0);
  } else {
    compare = (a, b) => cmpFrac(criterionValue(c, b.stats), criterionValue(c, a.stats));
  }

  const sorted = [...items].sort(compare);
  const blocks: RankItem[][] = [];
  for (const item of sorted) {
    const last = blocks.at(-1);
    if (last && compare(last[0], item) === 0) last.push(item);
    else blocks.push([item]);
  }
  return blocks.flatMap((block) => splitByCriteria(block, rest, opts));
}

const byReference = (a: RankItem, b: RankItem) =>
  (a.seed ?? 999) - (b.seed ?? 999) || a.name.localeCompare(b.name, 'es');

export interface RankedEntry {
  item: RankItem;
  tieUnresolved: boolean;
  tieResolvedManually: boolean;
}

/** Ordena aplicando los criterios y el orden manual; devuelve también los empates. */
export function rankItems(
  items: RankItem[],
  criteria: readonly Tiebreaker[],
  opts: RankOptions,
): { ranked: RankedEntry[]; ties: TieCluster[] } {
  const ranked: RankedEntry[] = [];
  const ties: TieCluster[] = [];
  for (const block of splitByCriteria(items, criteria, opts)) {
    if (block.length === 1) {
      ranked.push({ item: block[0], tieUnresolved: false, tieResolvedManually: false });
      continue;
    }
    const ids = block.map((i) => i.playerId);
    const manual = opts.manual(ids);
    const from = ranked.length + 1;
    const ordered = manual
      ? manual.map((id) => block.find((i) => i.playerId === id)!)
      : [...block].sort(byReference); // solo referencia visual provisional
    for (const item of ordered) {
      ranked.push({ item, tieUnresolved: !manual, tieResolvedManually: !!manual });
    }
    ties.push({ playerIds: ordered.map((i) => i.playerId), from, to: from + block.length - 1, manual: !!manual });
  }
  return { ranked, ties };
}

// ─────────────────────────── Tabla de un grupo / liga ───────────────────────────

export interface GroupStandingsInput {
  members: readonly StandingMember[];
  /** Partidas TERMINADAS del grupo. */
  finished: readonly StandingMatch[];
  /** Cantidad total de partidas del grupo (para saber si terminó). */
  totalMatches: number;
  points: Points;
  tiebreakers: readonly Tiebreaker[];
  manual?: ManualOrderLookup;
}

export function computeGroupStandings(input: GroupStandingsInput): GroupStandings {
  const { members, finished, points } = input;
  const manual = input.manual ?? NO_MANUAL_ORDER;

  // Fuera de la tabla: se retiró durante la fase (perdió partidas por retiro) o antes de la fase siguiente
  const retiredDuringPhase = (m: StandingMember) =>
    !!m.absent ||
    (m.withdrawn &&
    (!!m.withdrewBeforeNextPhase ||
      finished.some(
        (x) => x.outcome === 'RETIRO' && (x.playerAId === m.playerId || x.playerBId === m.playerId) && x.winnerId !== m.playerId,
      )));

  const items = (list: readonly StandingMember[]): RankItem[] =>
    list.map((m) => ({ playerId: m.playerId, name: m.name, seed: m.seed, stats: computeStats(m.playerId, finished, points) }));

  const eligible = members.filter((m) => !retiredDuringPhase(m));
  const ineligible = members.filter((m) => retiredDuringPhase(m));

  const headToHead = (ids: readonly number[]) => {
    const set = new Set(ids);
    const mini = finished.filter((m) => set.has(m.playerAId) && set.has(m.playerBId));
    return new Map(ids.map((id) => [id, computeStats(id, mini, points).points]));
  };

  const { ranked, ties } = rankItems(items(eligible), rankingCriteria(input.tiebreakers), {
    headToHead,
    manual,
  });

  const rows: StandingRow[] = ranked.map((r, i) => ({
    ...r.item.stats,
    playerId: r.item.playerId,
    position: i + 1,
    eligible: true,
    withdrawn: members.find((m) => m.playerId === r.item.playerId)!.withdrawn,
    absent: false,
    tieUnresolved: r.tieUnresolved,
    tieResolvedManually: r.tieResolvedManually,
  }));
  for (const item of items(ineligible).sort((a, b) => a.name.localeCompare(b.name, 'es'))) {
    rows.push({
      ...item.stats,
      playerId: item.playerId,
      position: rows.length + 1,
      eligible: false,
      withdrawn: members.find((m) => m.playerId === item.playerId)!.withdrawn,
      absent: !!members.find((m) => m.playerId === item.playerId)!.absent,
      tieUnresolved: false,
      tieResolvedManually: false,
    });
  }

  return { rows, complete: finished.length >= input.totalMatches, ties };
}

/** Qué hay en la posición `p` de una tabla (para completar lugares "por definir"). */
export type PositionResolution = { kind: 'PLAYER'; playerId: number } | { kind: 'PENDING' } | { kind: 'VACANT' };

export function positionAt(standings: GroupStandings, position: number): PositionResolution {
  if (!standings.complete) return { kind: 'PENDING' };
  const row = standings.rows[position - 1];
  if (!row || !row.eligible) return { kind: 'VACANT' };
  if (row.tieUnresolved) return { kind: 'PENDING' };
  return { kind: 'PLAYER', playerId: row.playerId };
}

// ─────────────────────────── Clasificados de una fase de grupos ───────────────────────────

export interface QualifierEntry {
  /** null = todavía no se sabe quién ocupa este puesto. */
  playerId: number | null;
  groupId: number;
  /** Posición en su grupo (1º, 2º, 3º…). */
  level: number;
  kind: 'DIRECTO' | 'MEJOR_POSICION';
}

/** Orden PROVISIONAL de los clasificados (sin ocultar "por definir"): lo usa la tabla general. */
export interface QualifierOrderEntry {
  playerId: number;
  level: number;
  /** Clasificó sin ninguna partida con números (solo W.O./retiros): va al final del ranking. */
  withoutPlaying: boolean;
  /** Empatado en todos los criterios con otro de su misma posición y sin orden manual. */
  tieUnresolved: boolean;
}

export interface PhaseQualification {
  /** Todas las partidas de la fase terminadas. */
  complete: boolean;
  /** Ranking de clasificados ("Clasificado nº k" = ranking[k-1]). */
  ranking: QualifierEntry[];
  /** Mismo orden que `ranking`, con el jugador aunque su lugar todavía sea "por definir". */
  order: QualifierOrderEntry[];
  /** Jugadores clasificados (también provisional mientras no termina la fase). */
  qualified: Map<number, 'DIRECTO' | 'MEJOR_POSICION'>;
  /** Empates entre jugadores de distintos grupos que afectan el ranking. */
  ties: TieCluster[];
}

export interface PhaseQualificationInput {
  groups: readonly { groupId: number; members: readonly StandingMember[]; standings: GroupStandings }[];
  qualifiersPerGroup: number;
  bestRanked: { position: number; count: number } | null;
  tiebreakers: readonly Tiebreaker[];
  manual?: ManualOrderLookup;
  /** true = la fase siguiente usa "Clasificado nº k": el orden entre grupos importa. */
  rankingNeeded: boolean;
}

/**
 * Ranking de clasificados (decidido por el dueño, ver CLAUDE.md):
 *  - SIEMPRE primero por posición en el grupo: todos los 1º, luego los 2º…, luego los mejores
 *    terceros (o la posición que tenga cupos de "mejores");
 *  - dentro de cada posición, por los criterios de desempate del formato, sin HEAD_TO_HEAD (no se
 *    enfrentaron), con PUNTOS TOTALES aunque los grupos tengan distinto tamaño (como en los torneos
 *    reales, p. ej. el Nacional de Bandas);
 *  - un empate que sobrevive a todos los criterios y afecta quién clasifica (corte de los mejores
 *    terceros) o el orden "Clasificado nº k" deja esos lugares "por definir" hasta el orden manual.
 *    Nunca se desempata por siembra ni por nombre;
 *  - CLASIFICADO SIN HABER JUGADO (decidido por el dueño): quien no tiene ninguna partida con números
 *    (todas sus victorias por W.O. o retiro, sin promedio) es el ÚLTIMO de los clasificados, sin
 *    importar su posición en el grupo ni sus puntos. Si son varios, entre ellos por posición en el
 *    grupo y luego por los criterios. En el corte de los mejores N-ésimos va detrás de los que jugaron.
 */
export function computePhaseQualification(input: PhaseQualificationInput): PhaseQualification {
  const { groups, qualifiersPerGroup: q, bestRanked } = input;
  const manual = input.manual ?? NO_MANUAL_ORDER;
  const complete = groups.every((g) => g.standings.complete);
  const criteria = crossGroupCriteria(input.tiebreakers);

  const ranking: QualifierEntry[] = [];
  const order: QualifierOrderEntry[] = [];
  const qualified = new Map<number, 'DIRECTO' | 'MEJOR_POSICION'>();
  const ties: TieCluster[] = [];
  // Clasificados sin haber jugado: se agregan al final del ranking (empates con posiciones relativas)
  const deferred: { entry: QualifierEntry; order: QualifierOrderEntry }[] = [];
  const deferredTies: TieCluster[] = [];

  const levels = Array.from({ length: q }, (_, i) => i + 1);
  if (bestRanked) levels.push(bestRanked.position);

  for (const level of levels) {
    const isBest = bestRanked !== null && level === bestRanked.position;
    const kind = isBest ? 'MEJOR_POSICION' : 'DIRECTO';
    // Fila de cada grupo en esta posición (sin vacantes)
    const rows = groups
      .map((g) => ({ g, row: g.standings.rows[level - 1] }))
      .filter((x) => x.row && x.row.eligible);
    const take = isBest ? Math.min(bestRanked.count, rows.length) : rows.length;

    const items: RankItem[] = rows.map(({ g, row }) => {
      const m = g.members.find((x) => x.playerId === row.playerId)!;
      return { playerId: row.playerId, name: m.name, seed: m.seed, stats: row };
    });
    // Primero los que jugaron alguna partida con números; detrás, los que solo ganaron por W.O./retiro
    const played = rankItems(items.filter((i) => !withoutPlaying(i.stats)), criteria, { headToHead: null, manual });
    const unplayed = rankItems(items.filter((i) => withoutPlaying(i.stats)), criteria, { headToHead: null, manual });
    const playedCount = played.ranked.length;
    const ranked = [...played.ranked, ...unplayed.ranked];
    const levelTies = [
      ...played.ties,
      ...unplayed.ties.map((t) => ({ ...t, from: t.from + playedCount, to: t.to + playedCount })),
    ];
    const selected = ranked.slice(0, take);
    for (const r of selected) qualified.set(r.item.playerId, kind);

    // ¿Se sabe quién ocupa cada puesto de ESTE nivel? Solo cuentan los empates de esta posición:
    // un empate entre posiciones que no clasifican (p. ej. 3º y 4º sin mejores terceros) no bloquea nada.
    const levelUndetermined = rows.some(({ row }) => row.tieUnresolved) || !complete;
    const cutoffSplitsTie = levelTies.some((t) => !t.manual && t.from <= take && t.to > take);
    const groupOf = (playerId: number) => rows.find((x) => x.row.playerId === playerId)!.g.groupId;

    const levelStart = ranking.length;
    const deferredStart = deferred.length;
    selected.forEach((r, i) => {
      const unresolved = r.tieUnresolved && (input.rankingNeeded || cutoffSplitsTie);
      const entry: QualifierEntry = {
        playerId: levelUndetermined || unresolved ? null : r.item.playerId,
        groupId: groupOf(r.item.playerId),
        level,
        kind,
      };
      const late = i >= playedCount;
      const orderEntry = { playerId: r.item.playerId, level, withoutPlaying: late, tieUnresolved: r.tieUnresolved };
      if (late) {
        deferred.push({ entry, order: orderEntry });
      } else {
        ranking.push(entry);
        order.push(orderEntry);
      }
    });

    if (complete && !rows.some(({ row }) => row.tieUnresolved)) {
      for (const t of levelTies) {
        const straddlesCut = t.from <= take && t.to > take;
        if (t.from <= playedCount) {
          if (input.rankingNeeded || straddlesCut) ties.push({ ...t, from: t.from + levelStart, to: t.to + levelStart });
        } else if ((input.rankingNeeded && t.from <= take) || straddlesCut) {
          const shift = deferredStart - playedCount;
          deferredTies.push({ ...t, from: t.from + shift, to: t.to + shift });
        }
      }
    }
  }

  // Los clasificados sin haber jugado cierran el ranking (en orden de posición en el grupo y criterios)
  const base = ranking.length;
  for (const d of deferred) {
    ranking.push(d.entry);
    order.push(d.order);
  }
  for (const t of deferredTies) ties.push({ ...t, from: t.from + base, to: t.to + base });

  return { complete, ranking, order, qualified, ties };
}

/** Sin ninguna partida con números (solo W.O. o retiros): no tiene promedio. */
export function withoutPlaying(s: StandingStats): boolean {
  return s.playedWithStats === 0;
}

// ─────────────────────────── Observación (columna OBSERVACIÓN de las tablas) ───────────────────────────

const lowerFirst = (text: string) => text.charAt(0).toLocaleLowerCase('es') + text.slice(1);

/**
 * Qué le toca a un jugador de una fase de grupos en la eliminación siguiente (cruce por ranking),
 * como en la columna OBSERVACIÓN de las planillas: "Directo a ronda de 64", "Ronda de ajuste" o
 * "Eliminado". Sin byes, los clasificados dicen "Clasificado a <primera ronda>".
 * null = todavía no se sabe (la fase no terminó o un empate sin resolver decide lo que le toca).
 * Un empate sin resolver solo deja en blanco a quien afecta:
 *  - empate entre grupos ("Clasificado nº 48 o 49"): si todos los puestos posibles dicen lo mismo
 *    (p. ej. los dos pasan directo), se muestra; si no (o si el empate decide quién clasifica), null;
 *  - un lugar "por definir" de un grupo (empate interno sin resolver): null para los de ese grupo;
 *  - los demás no clasificados son "Eliminado".
 * `adj` es el del cuadro realmente generado (sus `entrants`), no el de la configuración.
 * `groupId`: grupo del jugador (para saber si su grupo tiene un lugar por definir).
 */
export function observationFor(
  playerId: number,
  q: PhaseQualification,
  adj: AdjustmentRound,
  opts: { groupPhaseComplete: boolean; groupId?: number | null },
): string | null {
  if (!opts.groupPhaseComplete || !q.complete) return null;
  const entrants = adj.direct + adj.adjustmentPlayers;
  const labelAt = (seed: number): string | null => {
    if (seed > entrants) return null; // el cuadro es más chico que el ranking: no se afirma nada
    if (adj.adjustmentPlayers === 0) return `Clasificado a ${lowerFirst(knockoutRoundName(adj.bracketSize))}`;
    return seed <= adj.direct ? `Directo a ${lowerFirst(knockoutRoundName(adj.nextRound))}` : 'Ronda de ajuste';
  };
  const index = q.ranking.findIndex((r) => r.playerId === playerId);
  if (index >= 0) return labelAt(index + 1);

  const openTies = q.ties.filter((t) => !t.manual);
  const tie = openTies.find((t) => t.playerIds.includes(playerId));
  if (tie) {
    // Todos los puestos que puede ocupar dicen lo mismo y todos clasifican: se sabe qué le toca
    if (tie.to > q.ranking.length) return null;
    const labels = new Set(Array.from({ length: tie.to - tie.from + 1 }, (_, i) => labelAt(tie.from + i)));
    return labels.size === 1 ? [...labels][0] : null;
  }
  if (q.qualified.has(playerId)) return null;
  // Lugares "por definir" que no explica un empate entre grupos: empate interno de ese grupo
  const inCrossTie = (seed: number) => openTies.some((t) => seed >= t.from && seed <= t.to);
  const openInGroup = q.ranking.some(
    (r, i) => r.playerId === null && !inCrossTie(i + 1) && (opts.groupId === undefined || r.groupId === opts.groupId),
  );
  return openInGroup ? null : 'Eliminado';
}

/** Criterios para comparar jugadores de grupos distintos: los del formato sin HEAD_TO_HEAD. */
export function crossGroupCriteria(tiebreakers: readonly Tiebreaker[]): Tiebreaker[] {
  return rankingCriteria(tiebreakers).filter((c) => c !== 'HEAD_TO_HEAD');
}

// ─────────────────────────── Tabla general de la fase de grupos ───────────────────────────

export interface OverallStandingRow extends StandingRow {
  groupId: number;
  groupName: string;
  /** Posición dentro de su grupo. */
  groupPosition: number;
  /** "Clasificado nº k" (solo si la fase siguiente siembra por ranking: cuadro RANKED). */
  seed: number | null;
  qualification: 'DIRECTO' | 'MEJOR_POSICION' | null;
  qualificationConfirmed: boolean;
}

export interface OverallStandingsInput {
  groups: readonly {
    groupId: number;
    groupName: string;
    members: readonly StandingMember[];
    standings: GroupStandings;
  }[];
  /** Criterios del formato (se usan sin HEAD_TO_HEAD y con puntos totales). */
  tiebreakers: readonly Tiebreaker[];
  qualification?: PhaseQualification;
  /** true = la fase siguiente es un cuadro RANKED: se muestra la siembra "Clasificado nº k". */
  showSeed: boolean;
}

/**
 * Tabla general: TODOS los jugadores de la fase de grupos en una sola tabla (decidido por el dueño):
 *  1. primero los clasificados, en su orden de clasificación (el de computePhaseQualification:
 *     posición en el grupo, criterios, y los que clasificaron sin jugar al final), así la franja de
 *     clasificados es continua;
 *  2. después los eliminados, por posición en el grupo y luego por los criterios del formato (sin
 *     HEAD_TO_HEAD, puntos totales);
 *  3. al final los que no pueden clasificar (retirados).
 * Los empates exactos (sin orden manual) comparten posición; nunca se desempata por siembra ni nombre.
 */
export function computeOverallStandings(input: OverallStandingsInput): OverallStandingRow[] {
  const criteria = crossGroupCriteria(input.tiebreakers);
  const all = input.groups.flatMap((g) =>
    g.standings.rows.map((row) => ({ g, row, member: g.members.find((m) => m.playerId === row.playerId) })),
  );
  type Entry = (typeof all)[number];
  const toItem = (x: Entry): RankItem => ({
    playerId: x.row.playerId,
    name: x.member?.name ?? '',
    seed: x.member?.seed ?? null,
    stats: x.row,
  });

  const q = input.qualification;
  const byId = new Map(all.map((x) => [x.row.playerId, x]));

  // 1. Clasificados en su orden; 2. eliminados por posición en el grupo y criterios
  type Placed = { item: RankItem; tieUnresolved: boolean; tieKey: string };
  const placed: Placed[] = [];
  for (const o of q?.order ?? []) {
    const x = byId.get(o.playerId);
    if (x?.row.eligible) placed.push({ item: toItem(x), tieUnresolved: o.tieUnresolved, tieKey: `Q${o.level}${o.withoutPlaying ? 'w' : ''}` });
  }
  const rest = all.filter((x) => x.row.eligible && !q?.qualified.has(x.row.playerId));
  for (const level of [...new Set(rest.map((x) => x.row.position))].sort((a, b) => a - b)) {
    const { ranked } = rankItems(rest.filter((x) => x.row.position === level).map(toItem), criteria, {
      headToHead: null,
      manual: NO_MANUAL_ORDER,
    });
    for (const r of ranked) placed.push({ item: r.item, tieUnresolved: r.tieUnresolved, tieKey: `E${level}` });
  }

  const seedOf = new Map<number, number>();
  if (q && input.showSeed) {
    q.ranking.forEach((entry, i) => {
      if (entry.playerId !== null) seedOf.set(entry.playerId, i + 1);
    });
  }

  const view = (x: Entry, position: number, tieUnresolved: boolean): OverallStandingRow => {
    const mark = x.row.eligible ? (q?.qualified.get(x.row.playerId) ?? null) : null;
    return {
      ...x.row,
      position,
      groupId: x.g.groupId,
      groupName: x.g.groupName,
      groupPosition: x.row.position,
      seed: seedOf.get(x.row.playerId) ?? null,
      qualification: mark,
      // Confirmado: la fase terminó y su lugar en el grupo no depende de un empate sin resolver
      qualificationConfirmed: mark !== null && !!q?.complete && !x.row.tieUnresolved,
      tieUnresolved,
      tieResolvedManually: false,
    };
  };

  const result: OverallStandingRow[] = [];
  placed.forEach((r, i) => {
    // Empatado en todo con el anterior (mismo bloque) → comparte su posición
    const prev = placed[i - 1];
    const shared =
      i > 0 && r.tieUnresolved && prev.tieUnresolved && prev.tieKey === r.tieKey && sameStats(prev.item.stats, r.item.stats, criteria);
    result.push(view(byId.get(r.item.playerId)!, shared ? result[i - 1].position : i + 1, r.tieUnresolved));
  });
  const ineligible = all
    .filter((x) => !x.row.eligible)
    .sort((a, b) => (a.member?.name ?? '').localeCompare(b.member?.name ?? '', 'es'));
  for (const x of ineligible) result.push(view(x, result.length + 1, false));
  return result;
}

function sameStats(a: StandingStats, b: StandingStats, criteria: readonly Tiebreaker[]): boolean {
  return criteria.every((c) => c === 'HEAD_TO_HEAD' || cmpFrac(criterionValue(c, a), criterionValue(c, b)) === 0);
}
