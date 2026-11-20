import {
  AUTO_ENTRANTS,
  type KnockoutPhase,
  type PhaseConfig,
  type PhaseType,
  type Rules,
  type TournamentConfig,
  resolveRules,
} from './config.types.js';
import {
  type BracketFeed,
  buildBracketFromLines,
  buildSeededBracket,
  groupCrossLines,
} from './bracket.js';
import { type ConfigIssue, MIN_GROUP_SIZE, validateTournamentConfig } from './config-validator.js';
import { groupLayout, groupLetter, orderBySeed, snakeDistribute } from './groups.js';
import { type Rng, secureRng } from './random.js';
import { roundRobin } from './round-robin.js';

/** Jugador inscrito, tal como lo necesita el motor. */
export interface EnrolledEntrant {
  tournamentPlayerId: number;
  playerId: number;
  name: string;
  seed: number | null;
}

/**
 * Origen de un lado de una partida (se guarda como MatchSlot).
 * Las fases se referencian por índice y los grupos/partidas por clave local:
 * fixture-writer.ts las traduce a ids de la base de datos.
 */
export type SlotSource =
  | { type: 'PLAYER'; entrant: EnrolledEntrant }
  | { type: 'GROUP_POSITION'; phaseIndex: number; groupKey: string; position: number }
  | { type: 'STANDING'; phaseIndex: number; position: number }
  | { type: 'QUALIFIER'; phaseIndex: number; rank: number }
  | { type: 'MATCH_WINNER'; matchKey: string }
  | { type: 'MATCH_LOSER'; matchKey: string };

export interface SlotPlan {
  source: SlotSource;
  label: string;
}

export interface MatchPlan {
  /** Clave única en todo el fixture, p. ej. "1:R2-1" o "0:A-3". */
  key: string;
  /** Número de partida dentro de la fase (P1, P2…). */
  order: number;
  round: number;
  roundName: string;
  leg: 1 | 2 | null;
  groupKey: string | null;
  a: SlotPlan;
  b: SlotPlan;
}

export interface GroupPlan {
  key: string;
  name: string;
  members: EnrolledEntrant[];
}

/** Lo que se guarda en Phase.settings. */
export interface PhaseSettings {
  rules: Rules;
  legs?: 1 | 2;
  qualification?: {
    qualifiersPerGroup?: number;
    bestRanked?: { position: number; count: number } | null;
    qualifiers?: number;
  };
  bracket?: {
    size: number;
    rounds: number;
    byes: number;
    entrants: number;
    pairing: KnockoutPhase['pairing'];
    thirdPlaceMatch: boolean;
    /** true = entran los que clasifiquen (`entrants: 'AUTO'`); el cuadro se puede volver a generar. */
    auto?: boolean;
  };
}

export interface PhasePlan {
  index: number;
  order: number;
  type: PhaseType;
  name: string;
  settings: PhaseSettings;
  groups: GroupPlan[];
  matches: MatchPlan[];
}

export interface FixturePlan {
  phases: PhasePlan[];
}

/** El formato no es válido para los inscritos actuales. */
export class FixtureConfigError extends Error {
  constructor(readonly issues: ConfigIssue[]) {
    super(issues.map((i) => i.message).join(' '));
  }
}

/**
 * Genera el fixture completo (sin tocar la base de datos):
 * grupos/liga con sus partidas y el cuadro de eliminación con lugares "por definir".
 */
export function buildFixture(
  config: TournamentConfig,
  entrants: readonly EnrolledEntrant[],
  rng: Rng = secureRng,
): FixturePlan {
  const validation = validateTournamentConfig(config, entrants.length);
  if (!validation.valid) throw new FixtureConfigError(validation.errors);

  const phases: PhasePlan[] = [];
  config.phases.forEach((phaseConfig, index) => {
    const base = {
      index,
      order: index + 1,
      type: phaseConfig.type,
      name: phaseConfig.name,
      settings: { rules: resolveRules(config.rules, phaseConfig) } as PhaseSettings,
    };
    let plan: PhasePlan;
    if (phaseConfig.type === 'ELIMINACION') {
      const prev = index === 0 ? null : phases[index - 1];
      const ranked =
        prev && phaseConfig.pairing === 'RANKED'
          ? { count: phaseConfig.entrants === AUTO_ENTRANTS ? plannedQualifiers(prev) : phaseConfig.entrants! }
          : null;
      plan = buildKnockoutPhase(base, phaseConfig, prev, entrants, rng, ranked);
    } else {
      // GRUPOS y TODOS_CONTRA_TODOS (por ahora siempre son la primera fase: reciben jugadores)
      plan = buildRoundRobinPhase(base, phaseConfig, entrants, rng);
    }
    phases.push(plan);
  });
  return { phases };
}

// ─────────────────────────── Grupos y liga ───────────────────────────

function buildRoundRobinPhase(
  base: Omit<PhasePlan, 'groups' | 'matches'>,
  phase: Exclude<PhaseConfig, KnockoutPhase>,
  entrants: readonly EnrolledEntrant[],
  rng: Rng,
): PhasePlan {
  const ordered = orderBySeed(entrants, rng);
  let groups: GroupPlan[];

  if (phase.type === 'GRUPOS') {
    const { sizes } = groupLayout(ordered.length, phase.groups);
    groups = snakeDistribute(ordered, sizes).map((members, i) => ({
      key: groupLetter(i),
      name: `Grupo ${groupLetter(i)}`,
      members,
    }));
  } else {
    // La liga se guarda como un único grupo (así comparte tabla de posiciones y lógica)
    groups = [{ key: 'L', name: phase.name, members: ordered }];
  }
  Object.assign(base.settings, roundRobinSettings(phase));

  const plan: PhasePlan = { ...base, groups, matches: [] };
  plan.matches = groupMatches(base.index, groups, phase.legs);
  return plan;
}

function roundRobinSettings(phase: Exclude<PhaseConfig, KnockoutPhase>): Pick<PhaseSettings, 'legs' | 'qualification'> {
  return phase.type === 'GRUPOS'
    ? { legs: phase.legs, qualification: { qualifiersPerGroup: phase.qualifiersPerGroup, bestRanked: phase.bestRanked ?? null } }
    : { legs: phase.legs, qualification: { qualifiers: phase.qualifiers } };
}

// ─────────────────────────── Turnos ───────────────────────────

/**
 * Torneo con turnos: las fases sin grupos ni partidas ("Iniciar"). Los grupos salen del sorteo de
 * cada turno (`buildShiftGroups`) y el cuadro de "Generar cuadro" (`buildKnockoutPlan`).
 */
export function buildPhaseShells(config: TournamentConfig): FixturePlan {
  return {
    phases: config.phases.map((phase, index) => ({
      index,
      order: index + 1,
      type: phase.type,
      name: phase.name,
      settings: {
        rules: resolveRules(config.rules, phase),
        ...(phase.type === 'ELIMINACION' ? {} : roundRobinSettings(phase)),
      },
      groups: [],
      matches: [],
    })),
  };
}

export interface ShiftDraw {
  /** Número global del primer grupo del turno (Grupo N). */
  firstNumber: number;
  /** Los que juegan el turno. */
  entrants: readonly EnrolledEntrant[];
  /** Mantener esta cantidad de grupos (volver a sortear sin renumerar); por defecto, la del formato. */
  groupCount?: number;
}

/** El tamaño de los grupos de un turno no sirve para el formato (se explica en `message`). */
export class ShiftDrawError extends Error {}

/**
 * Sorteo de los grupos de UN turno: siembra + serpiente solo con sus jugadores, grupos numerados
 * desde `firstNumber` ("Grupo 7", "Grupo 8"…; la clave es el número) y sus partidas.
 */
export function buildShiftGroups(
  config: TournamentConfig,
  phaseIndex: number,
  draw: ShiftDraw,
  rng: Rng = secureRng,
): { groups: GroupPlan[]; matches: MatchPlan[] } {
  const phase = config.phases[phaseIndex];
  if (phase?.type !== 'GRUPOS') throw new Error('Los turnos solo sortean una fase de grupos');
  const count = draw.entrants.length;
  const { sizes } = groupLayout(
    count,
    draw.groupCount ? { mode: 'GROUP_COUNT', value: Math.min(draw.groupCount, count) } : phase.groups,
  );
  const problem = groupSizeProblem(sizes, phase.qualifiersPerGroup, phase.bestRanked?.position ?? null);
  if (count < MIN_GROUP_SIZE) throw new ShiftDrawError(`El turno necesita al menos ${MIN_GROUP_SIZE} jugadores (tiene ${count}).`);
  if (problem) throw new ShiftDrawError(problem);
  const groups = snakeDistribute(orderBySeed(draw.entrants, rng), sizes).map((members, i) => ({
    key: String(draw.firstNumber + i),
    name: `Grupo ${draw.firstNumber + i}`,
    members,
  }));
  return { groups, matches: groupMatches(phaseIndex, groups, phase.legs) };
}

/** Por qué estos tamaños de grupo no sirven (null = sirven). Lo usan el sorteo y "mover jugadores". */
export function groupSizeProblem(sizes: readonly number[], qualifiersPerGroup: number, bestPosition: number | null): string | null {
  if (!sizes.length) return 'No hay jugadores para armar grupos.';
  const minSize = Math.min(...sizes);
  if (minSize < MIN_GROUP_SIZE) return `Cada grupo debe tener al menos ${MIN_GROUP_SIZE} jugadores.`;
  if (qualifiersPerGroup >= minSize) return `Clasifican ${qualifiersPerGroup} por grupo: ningún grupo puede quedar con ${minSize} jugadores.`;
  if (bestPosition && bestPosition > minSize) {
    return `Hay "mejores ${bestPosition}º": todos los grupos necesitan al menos ${bestPosition} jugadores.`;
  }
  return null;
}

/** Partidas todos contra todos de cada grupo, numeradas por jornada y grupo. */
export function groupMatches(phaseIndex: number, groups: readonly GroupPlan[], legs: 1 | 2): MatchPlan[] {
  const raw: Omit<MatchPlan, 'order'>[] = [];
  for (const group of groups) {
    for (const round of roundRobin(group.members.length, legs)) {
      round.pairings.forEach(({ a, b }, i) => {
        raw.push({
          key: `${phaseIndex}:${group.key}-${round.round}-${i + 1}`,
          round: round.round,
          roundName: `Jornada ${round.round}`,
          leg: legs === 2 ? round.leg : null,
          groupKey: group.key,
          a: playerSlot(group.members[a]),
          b: playerSlot(group.members[b]),
        });
      });
    }
  }
  // Orden: jornada 1 de todos los grupos, luego jornada 2…
  raw.sort((x, y) => x.round - y.round || (x.groupKey ?? '').localeCompare(y.groupKey ?? ''));
  return raw.map((m, i) => ({ ...m, order: i + 1 }));
}

// ─────────────────────────── Eliminación ───────────────────────────

/**
 * Clasificados de una fase de grupos recién sorteada (todos elegibles): Σ min(clasificados por grupo,
 * tamaño del grupo), más los mejores N.º. Con retiros o ausencias el número real lo da `countQualifiers`.
 */
function plannedQualifiers(prev: PhasePlan): number {
  const q = prev.settings.qualification ?? {};
  if (prev.type !== 'GRUPOS') return q.qualifiers ?? 0;
  return countQualifiers(prev.groups.map((g) => g.members.length), q.qualifiersPerGroup ?? 0, q.bestRanked ?? null);
}

/**
 * Cuántos clasifican de una fase de grupos según cuántos jugadores ELEGIBLES tiene cada grupo:
 * Σ min(clasificados por grupo, elegibles), más los mejores N.º (de los grupos que tienen ese puesto).
 */
export function countQualifiers(
  eligiblePerGroup: readonly number[],
  qualifiersPerGroup: number,
  bestRanked: { position: number; count: number } | null,
): number {
  const direct = eligiblePerGroup.reduce((sum, n) => sum + Math.min(qualifiersPerGroup, n), 0);
  const best = bestRanked ? Math.min(bestRanked.count, eligiblePerGroup.filter((n) => n >= bestRanked.position).length) : 0;
  return direct + best;
}

/**
 * Solo el cuadro de la fase `phaseIndex` (eliminación RANKED después de grupos o liga) con `qualifiers`
 * lugares "Clasificado nº k": lo usa "Generar cuadro" para rehacerlo con los que realmente clasifican.
 */
export function buildKnockoutPlan(config: TournamentConfig, phaseIndex: number, qualifiers: number): PhasePlan {
  const phase = config.phases[phaseIndex];
  const prevConfig = config.phases[phaseIndex - 1];
  if (phase?.type !== 'ELIMINACION' || !prevConfig || phase.pairing !== 'RANKED') {
    throw new Error('El cuadro solo se puede rehacer en una eliminación por ranking que viene de otra fase');
  }
  if (qualifiers < 2) {
    throw new FixtureConfigError([{ path: `phases[${phaseIndex}].entrants`, message: 'Para armar el cuadro hacen falta al menos 2 clasificados.' }]);
  }
  const base = {
    index: phaseIndex,
    order: phaseIndex + 1,
    type: phase.type,
    name: phase.name,
    settings: { rules: resolveRules(config.rules, phase) } as PhaseSettings,
  };
  const prev = { index: phaseIndex - 1, type: prevConfig.type, name: prevConfig.name };
  return buildKnockoutPhase(base, phase, prev, [], secureRng, { count: qualifiers });
}

type PrevPhase = Pick<PhasePlan, 'index' | 'type' | 'name'> & { groups?: GroupPlan[] };

function buildKnockoutPhase(
  base: Omit<PhasePlan, 'groups' | 'matches'>,
  phase: KnockoutPhase,
  prevPlan: PrevPhase | null,
  entrants: readonly EnrolledEntrant[],
  rng: Rng,
  ranked: { count: number } | null,
): PhasePlan {
  type Ref = SlotPlan;
  let bracket;

  if (!prevPlan) {
    // Primera fase: jugadores concretos por siembra (sin siembra: al azar)
    const seeded = orderBySeed(entrants, rng).map(playerSlot);
    bracket = buildSeededBracket<Ref>(seeded, { thirdPlaceMatch: phase.thirdPlaceMatch });
  } else if (!ranked) {
    // GROUP_CROSS: 1A-2B…
    const groups = prevPlan.groups ?? [];
    const lines = groupCrossLines(groups.length).map(({ group, position }) =>
      groupPositionSlot(prevPlan.index, groups[group].key, position),
    );
    bracket = buildBracketFromLines<Ref>(lines, { thirdPlaceMatch: phase.thirdPlaceMatch });
  } else {
    // RANKED: ranking de clasificados (liga: posiciones; grupos: "Clasificado nº k")
    const refs: Ref[] = Array.from({ length: ranked.count }, (_, i) =>
      prevPlan.type === 'TODOS_CONTRA_TODOS'
        ? {
            source: { type: 'STANDING', phaseIndex: prevPlan.index, position: i + 1 },
            label: `${i + 1}º ${prevPlan.name}`,
          }
        : {
            source: { type: 'QUALIFIER', phaseIndex: prevPlan.index, rank: i + 1 },
            label: `Clasificado nº${i + 1}`,
          },
    );
    bracket = buildSeededBracket<Ref>(refs, { thirdPlaceMatch: phase.thirdPlaceMatch });
  }

  const auto = phase.entrants === AUTO_ENTRANTS;
  base.settings.bracket = {
    size: bracket.size,
    rounds: bracket.rounds,
    byes: bracket.byes,
    entrants: ranked?.count ?? (typeof phase.entrants === 'number' ? phase.entrants : entrants.length),
    pairing: phase.pairing,
    thirdPlaceMatch: phase.thirdPlaceMatch,
    ...(auto ? { auto: true } : {}),
  };

  // Orden de las partidas: por ronda; el tercer puesto antes de la final
  const sorted = [...bracket.matches].sort(
    (x, y) => x.round - y.round || Number(y.isThirdPlace) - Number(x.isThirdPlace) || x.position - y.position,
  );
  const orderByKey = new Map(sorted.map((m, i) => [m.key, i + 1]));
  const keyOf = (local: string) => `${base.index}:${local}`;
  const feedToSlot = (feed: BracketFeed<Ref>): SlotPlan => {
    if (feed.kind === 'ENTRANT') return feed.entrant;
    const order = orderByKey.get(feed.matchKey)!;
    return feed.kind === 'WINNER'
      ? { source: { type: 'MATCH_WINNER', matchKey: keyOf(feed.matchKey) }, label: `Ganador P${order}` }
      : { source: { type: 'MATCH_LOSER', matchKey: keyOf(feed.matchKey) }, label: `Perdedor P${order}` };
  };

  const matches: MatchPlan[] = sorted.map((m) => ({
    key: keyOf(m.key),
    order: orderByKey.get(m.key)!,
    round: m.round,
    roundName: m.roundName,
    leg: null,
    groupKey: null,
    a: feedToSlot(m.a),
    b: feedToSlot(m.b),
  }));

  return { ...base, groups: [], matches };
}

// ─────────────────────────── Ayudantes ───────────────────────────

function playerSlot(entrant: EnrolledEntrant): SlotPlan {
  return { source: { type: 'PLAYER', entrant }, label: entrant.name };
}

function groupPositionSlot(phaseIndex: number, groupKey: string, position: number): SlotPlan {
  return {
    source: { type: 'GROUP_POSITION', phaseIndex, groupKey, position },
    label: `${position}º Grupo ${groupKey}`,
  };
}
