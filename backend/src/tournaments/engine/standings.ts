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
  innings: number | null;
  highRunA: number | null;
  highRunB: number | null;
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
  innings: number;
  /** Partidas con números (sin W.O. ni retiros). */
  playedWithStats: number;
  /** Carambolas ÷ entradas (redondeado a 3 decimales; 0 sin entradas). */
  average: number;
  highRun: number;
}

export interface StandingRow extends StandingStats {
  playerId: number;
  position: number;
  /** false = se retiró durante la fase: va al final y no clasifica. */
  eligible: boolean;
  withdrawn: boolean;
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

/**
 * Criterios de clasificación para pasar de fase de grupos al cuadro final.
 * En billar a tres bandas, el promedio general es el criterio principal para
 * comparar jugadores que provienen de grupos distintos.
 */
export function qualificationCriteria(tiebreakers: readonly Tiebreaker[]): Tiebreaker[] {
  // Para clasificación entre grupos: GENERAL_AVERAGE primero, luego POINTS,
  // HIGH_RUN y CAROM_DIFFERENCE. Se ignora HEAD_TO_HEAD (no jugaron entre sí).
  const base: Tiebreaker[] = ['GENERAL_AVERAGE', 'POINTS', 'HIGH_RUN', 'CAROM_DIFFERENCE'];
  // Añadir cualquier criterio extra del formato que no esté ya en la lista
  for (const t of tiebreakers) {
    if (t !== 'HEAD_TO_HEAD' && !base.includes(t)) base.push(t);
  }
  return base;
}

// ─────────────────────────── Estadísticas ───────────────────────────

export function emptyStats(): StandingStats {
  return {
    played: 0, won: 0, drawn: 0, lost: 0, points: 0,
    caromsFor: 0, caromsAgainst: 0, caromDiff: 0, innings: 0,
    playedWithStats: 0, average: 0, highRun: 0,
  };
}

export function computeStats(playerId: number, matches: readonly StandingMatch[], points: Points): StandingStats {
  const s = emptyStats();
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
      s.points += points.loss;
    }
    if (m.outcome === 'NORMAL' && m.caromsA !== null && m.caromsB !== null && m.innings !== null) {
      s.playedWithStats++;
      s.caromsFor += isA ? m.caromsA : m.caromsB;
      s.caromsAgainst += isA ? m.caromsB : m.caromsA;
      s.innings += m.innings;
      s.highRun = Math.max(s.highRun, (isA ? m.highRunA : m.highRunB) ?? 0);
    }
  }
  s.caromDiff = s.caromsFor - s.caromsAgainst;
  s.average = s.innings > 0 ? Math.round((s.caromsFor / s.innings) * 1000) / 1000 : 0;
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
  /** Comparar por partida jugada (grupos de distinto tamaño). */
  perMatch: boolean;
  manual: ManualOrderLookup;
}

function criterionValue(c: Exclude<Tiebreaker, 'HEAD_TO_HEAD'>, s: StandingStats, perMatch: boolean): Frac {
  const per = (n: number, d: number): Frac => (perMatch ? { n, d: Math.max(d, 1) } : { n, d: 1 });
  switch (c) {
    case 'POINTS':
      return per(s.points, s.played);
    case 'WINS':
      return per(s.won, s.played);
    case 'GENERAL_AVERAGE':
      return s.innings > 0 ? { n: s.caromsFor, d: s.innings } : { n: 0, d: 1 };
    case 'HIGH_RUN':
      return { n: s.highRun, d: 1 };
    case 'CAROM_DIFFERENCE':
      return per(s.caromDiff, s.playedWithStats);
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
    compare = (a, b) => cmpFrac(criterionValue(c, b.stats, opts.perMatch), criterionValue(c, a.stats, opts.perMatch));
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
    m.withdrawn &&
    (!!m.withdrewBeforeNextPhase ||
      finished.some(
        (x) => x.outcome === 'RETIRO' && (x.playerAId === m.playerId || x.playerBId === m.playerId) && x.winnerId !== m.playerId,
      ));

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
    perMatch: false,
    manual,
  });

  const rows: StandingRow[] = ranked.map((r, i) => ({
    ...r.item.stats,
    playerId: r.item.playerId,
    position: i + 1,
    eligible: true,
    withdrawn: members.find((m) => m.playerId === r.item.playerId)!.withdrawn,
    tieUnresolved: r.tieUnresolved,
    tieResolvedManually: r.tieResolvedManually,
  }));
  for (const item of items(ineligible).sort((a, b) => a.name.localeCompare(b.name, 'es'))) {
    rows.push({
      ...item.stats,
      playerId: item.playerId,
      position: rows.length + 1,
      eligible: false,
      withdrawn: true,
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

export interface PhaseQualification {
  /** Todas las partidas de la fase terminadas. */
  complete: boolean;
  /** Ranking de clasificados ("Clasificado nº k" = ranking[k-1]). */
  ranking: QualifierEntry[];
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
 * Ranking global de clasificados de fase de grupos hacia la fase eliminatoria:
 * 1. Se seleccionan los clasificados de cada grupo (1ºs, 2ºs directos y mejores terceros si aplica).
 * 2. Se ordenan todos los clasificados unificadamente bajo la jerarquía oficial de 3 bandas:
 *    Puntos (Pts) -> Promedio General (Prom) -> Serie Mayor (MS) -> Diferencia de carambolas.
 * De esta forma, el Puesto #1 de la tabla general enfrenta al último clasificado (#K), etc.
 */
export function computePhaseQualification(input: PhaseQualificationInput): PhaseQualification {
  const { groups, qualifiersPerGroup: q, bestRanked } = input;
  const manual = input.manual ?? NO_MANUAL_ORDER;
  const complete = groups.every((g) => g.standings.complete);
  const perMatch = new Set(groups.map((g) => g.members.length)).size > 1;

  const ranking: QualifierEntry[] = [];
  const qualified = new Map<number, 'DIRECTO' | 'MEJOR_POSICION'>();
  const ties: TieCluster[] = [];

  const levels = Array.from({ length: q }, (_, i) => i + 1);
  if (bestRanked) levels.push(bestRanked.position);

  interface SelectedQualifier {
    item: RankItem;
    groupId: number;
    level: number;
    kind: 'DIRECTO' | 'MEJOR_POSICION';
    tieUnresolved: boolean;
  }
  const allSelected: SelectedQualifier[] = [];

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

    const selectCriteria: readonly Tiebreaker[] = ['POINTS', 'GENERAL_AVERAGE', 'HIGH_RUN', 'CAROM_DIFFERENCE'];
    const { ranked } = rankItems(items, selectCriteria, { headToHead: null, perMatch, manual });
    const selected = ranked.slice(0, take);
    for (const r of selected) {
      qualified.set(r.item.playerId, kind);
      const gId = rows.find((x) => x.row.playerId === r.item.playerId)!.g.groupId;
      allSelected.push({ item: r.item, groupId: gId, level, kind, tieUnresolved: r.tieUnresolved });
    }
  }

  // Ordenamiento global de clasificación (seeding 1 a K para el cuadro):
  // Jerarquía estricta: Puntos -> Promedio General -> Serie Mayor -> Diferencia carambolas
  const globalCriteria: readonly Tiebreaker[] = ['POINTS', 'GENERAL_AVERAGE', 'HIGH_RUN', 'CAROM_DIFFERENCE'];
  const anyGroupTie = groups.some((g) => g.standings.rows.some((r) => r.tieUnresolved));
  const undetermined = !complete || anyGroupTie;

  const { ranked: globalRanked, ties: globalTies } = rankItems(
    allSelected.map((x) => x.item),
    globalCriteria,
    { headToHead: null, perMatch, manual },
  );

  for (const r of globalRanked) {
    const orig = allSelected.find((x) => x.item.playerId === r.item.playerId)!;
    const unresolved = r.tieUnresolved && input.rankingNeeded;
    ranking.push({
      playerId: undetermined || unresolved ? null : r.item.playerId,
      groupId: orig.groupId,
      level: orig.level,
      kind: orig.kind,
    });
  }

  if (complete && !anyGroupTie && input.rankingNeeded) {
    for (const t of globalTies) {
      ties.push(t);
    }
  }

  return { complete, ranking, qualified, ties };
}

// ─────────────────────────── Tabla General de Posiciones (Ranking Global) ───────────────────────────

export interface OverallStandingRow extends StandingRow {
  groupId: number;
  groupName: string;
  groupPosition: number;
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
  qualification?: PhaseQualification;
  manual?: ManualOrderLookup;
}

/**
 * Tabla General unificada de todos los participantes de la fase de grupos.
 * Ordena del puesto 1 al N aplicando la jerarquía oficial:
 * 1. Puntos (Pts)
 * 2. Promedio General (Prom = CF / Ent)
 * 3. Serie Mayor (MS)
 * 4. Diferencia de carambolas (CF - CC)
 */
export function computeOverallStandings(input: OverallStandingsInput): OverallStandingRow[] {
  const manual = input.manual ?? NO_MANUAL_ORDER;
  const perMatch = new Set(input.groups.map((g) => g.members.length)).size > 1;
  const criteria: readonly Tiebreaker[] = ['POINTS', 'GENERAL_AVERAGE', 'HIGH_RUN', 'CAROM_DIFFERENCE'];

  const allRows: {
    groupId: number;
    groupName: string;
    member: StandingMember;
    row: StandingRow;
  }[] = [];

  for (const g of input.groups) {
    for (const row of g.standings.rows) {
      const member = g.members.find((m) => m.playerId === row.playerId);
      if (member) {
        allRows.push({ groupId: g.groupId, groupName: g.groupName, member, row });
      }
    }
  }

  const eligibleItems: RankItem[] = allRows
    .filter((x) => x.row.eligible)
    .map(({ member, row }) => ({
      playerId: member.playerId,
      name: member.name,
      seed: member.seed,
      stats: row,
    }));

  const { ranked } = rankItems(eligibleItems, criteria, { headToHead: null, perMatch, manual });

  const seedMap = new Map<number, number>();
  if (input.qualification) {
    for (let i = 0; i < input.qualification.ranking.length; i++) {
      const pid = input.qualification.ranking[i].playerId;
      if (pid !== null) seedMap.set(pid, i + 1);
    }
  }

  const result: OverallStandingRow[] = [];
  let pos = 1;

  for (const r of ranked) {
    const orig = allRows.find((x) => x.member.playerId === r.item.playerId)!;
    const qualMark = input.qualification?.qualified.get(r.item.playerId) ?? null;
    const confirmed = qualMark !== null && !!input.qualification?.complete && !r.tieUnresolved;

    result.push({
      ...orig.row,
      position: pos++,
      groupId: orig.groupId,
      groupName: orig.groupName,
      groupPosition: orig.row.position,
      qualification: qualMark,
      qualificationConfirmed: confirmed,
      seed: seedMap.get(r.item.playerId) ?? null,
      tieUnresolved: r.tieUnresolved,
      tieResolvedManually: r.tieResolvedManually,
    });
  }

  const ineligible = allRows.filter((x) => !x.row.eligible);
  for (const x of ineligible.sort((a, b) => a.member.name.localeCompare(b.member.name, 'es'))) {
    result.push({
      ...x.row,
      position: pos++,
      groupId: x.groupId,
      groupName: x.groupName,
      groupPosition: x.row.position,
      qualification: null,
      qualificationConfirmed: false,
      seed: null,
      tieUnresolved: false,
      tieResolvedManually: false,
    });
  }

  return result;
}
