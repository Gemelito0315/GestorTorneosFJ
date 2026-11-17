import {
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
import { type ConfigIssue, validateTournamentConfig } from './config-validator.js';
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
      plan = buildKnockoutPhase(base, phaseConfig, index === 0 ? null : phases[index - 1], config.phases[index - 1], entrants, rng);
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
    base.settings.legs = phase.legs;
    base.settings.qualification = {
      qualifiersPerGroup: phase.qualifiersPerGroup,
      bestRanked: phase.bestRanked ?? null,
    };
  } else {
    // La liga se guarda como un único grupo (así comparte tabla de posiciones y lógica)
    groups = [{ key: 'L', name: phase.name, members: ordered }];
    base.settings.legs = phase.legs;
    base.settings.qualification = { qualifiers: phase.qualifiers };
  }

  const plan: PhasePlan = { ...base, groups, matches: [] };
  plan.matches = groupMatches(base.index, groups, phase.legs);
  return plan;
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

function buildKnockoutPhase(
  base: Omit<PhasePlan, 'groups' | 'matches'>,
  phase: KnockoutPhase,
  prevPlan: PhasePlan | null,
  prevConfig: PhaseConfig | undefined,
  entrants: readonly EnrolledEntrant[],
  rng: Rng,
): PhasePlan {
  type Ref = SlotPlan;
  let bracket;

  if (!prevPlan || !prevConfig) {
    // Primera fase: jugadores concretos por siembra (sin siembra: al azar)
    const ranked = orderBySeed(entrants, rng).map(playerSlot);
    bracket = buildSeededBracket<Ref>(ranked, { thirdPlaceMatch: phase.thirdPlaceMatch });
  } else if (phase.pairing === 'GROUP_CROSS') {
    const lines = groupCrossLines(prevPlan.groups.length).map(({ group, position }) =>
      groupPositionSlot(prevPlan, prevPlan.groups[group].key, position),
    );
    bracket = buildBracketFromLines<Ref>(lines, { thirdPlaceMatch: phase.thirdPlaceMatch });
  } else {
    // RANKED: ranking de clasificados (liga: posiciones; grupos: "Clasificado nº k")
    const count = phase.entrants!;
    const ranked: Ref[] = Array.from({ length: count }, (_, i) =>
      prevConfig.type === 'TODOS_CONTRA_TODOS'
        ? {
            source: { type: 'STANDING', phaseIndex: prevPlan.index, position: i + 1 },
            label: `${i + 1}º ${prevPlan.name}`,
          }
        : {
            source: { type: 'QUALIFIER', phaseIndex: prevPlan.index, rank: i + 1 },
            label: `Clasificado nº${i + 1}`,
          },
    );
    bracket = buildSeededBracket<Ref>(ranked, { thirdPlaceMatch: phase.thirdPlaceMatch });
  }

  base.settings.bracket = {
    size: bracket.size,
    rounds: bracket.rounds,
    byes: bracket.byes,
    entrants: phase.entrants ?? entrants.length,
    pairing: phase.pairing,
    thirdPlaceMatch: phase.thirdPlaceMatch,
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

function groupPositionSlot(phase: PhasePlan, groupKey: string, position: number): SlotPlan {
  return {
    source: { type: 'GROUP_POSITION', phaseIndex: phase.index, groupKey, position },
    label: `${position}º Grupo ${groupKey}`,
  };
}
