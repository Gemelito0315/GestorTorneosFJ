import {
  AUTO_ENTRANTS,
  type GroupsPhase,
  type KnockoutPhase,
  type LeaguePhase,
  type PhaseConfig,
  type PhaseType,
  type TournamentConfig,
  effectiveBestOfSets,
  resolveRules,
} from './config.types.js';
import { adjustmentRound, bracketRoundNames, isPowerOfTwo, knockoutMatchCount, knockoutRoundName, nextPowerOfTwo } from './bracket.js';
import { groupLayout } from './groups.js';
import { roundRobinMatchCount } from './round-robin.js';

export interface ConfigIssue {
  /** Dónde está el problema, p. ej. "phases[1].entrants". */
  path: string;
  message: string;
  /**
   * Problema que depende de la cantidad de jugadores, rebajado a advertencia al crear o editar el
   * formato (`validateConfigForEditing`). Bloquea recién al generar el fixture o sortear.
   */
  deferred?: true;
}

export interface PhaseSummary {
  index: number;
  name: string;
  type: PhaseType;
  /** Texto para el resumen del asistente: "4 grupos de 4 · solo ida · clasifican 2 por grupo". */
  description: string;
  /** Jugadores que entran a la fase (null si aún no se conoce). */
  entrants: number | null;
  /** Jugadores que pasan a la fase siguiente. */
  qualifiers: number | null;
  matchCount: number | null;
  groupSizes?: number[];
  /** Rondas del cuadro: ["Cuartos de final", "Semifinal", "Final"]. */
  rounds?: string[];
  byes?: number;
  /** true = la eliminación recibe a los que clasifiquen (`entrants: 'AUTO'`). */
  autoEntrants?: boolean;
}

export interface ConfigValidation {
  valid: boolean;
  errors: ConfigIssue[];
  warnings: ConfigIssue[];
  summary: { playerCount: number | null; phases: PhaseSummary[]; totalMatches: number | null };
}

/**
 * Qué fase puede ir después de cuál. ES EL ÚNICO LUGAR que hay que tocar para
 * permitir nuevas secuencias (p. ej. GRUPOS → GRUPOS para una segunda ronda de grupos);
 * ver "Encadenar fases" en CLAUDE.md.
 */
export const ALLOWED_NEXT_PHASE: Record<'START' | PhaseType, readonly PhaseType[]> = {
  START: ['GRUPOS', 'TODOS_CONTRA_TODOS', 'ELIMINACION'],
  GRUPOS: ['ELIMINACION'],
  TODOS_CONTRA_TODOS: ['ELIMINACION'],
  ELIMINACION: [],
};

export const MIN_GROUP_SIZE = 3;
export const MAX_PLAYERS = 256;

const PHASE_LABEL: Record<PhaseType, string> = {
  GRUPOS: 'fase de grupos',
  TODOS_CONTRA_TODOS: 'liga (todos contra todos)',
  ELIMINACION: 'eliminación',
};

const legsText = (legs: 1 | 2) => (legs === 2 ? 'ida y vuelta' : 'solo ida');

/**
 * Valida la COHERENCIA del formato (la forma la valida TournamentConfigDto).
 * Sin `playerCount` revisa lo que se puede saber del formato; con `playerCount`
 * (al validar con inscritos y al generar el fixture) revisa también tamaños de grupos, cupos, etc.
 */
export interface ActualSizes {
  /**
   * Lugares del cuadro YA GENERADO de cada eliminación con "los que clasifiquen" (índice de fase →
   * entrants guardado en Phase.settings.bracket). Con retiros difiere de lo que da el formato con todos
   * los inscritos: el resumen muestra el número real, el mismo que el cuadro.
   */
  autoKnockoutEntrants?: ReadonlyMap<number, number>;
}

export function validateTournamentConfig(
  config: TournamentConfig,
  playerCount: number | null = null,
  actual: ActualSizes = {},
): ConfigValidation {
  const errors: ConfigIssue[] = [];
  const warnings: ConfigIssue[] = [];
  const phases: PhaseSummary[] = [];
  const error = (path: string, message: string) => errors.push({ path, message });
  const warn = (path: string, message: string) => warnings.push({ path, message });

  if (playerCount !== null && playerCount > MAX_PLAYERS) {
    error('players', `Un torneo admite como máximo ${MAX_PLAYERS} jugadores.`);
  }

  const tiebreakers = config.rules.tiebreakers;
  if (new Set(tiebreakers).size !== tiebreakers.length) {
    error('rules.tiebreakers', 'Los criterios de desempate no se pueden repetir.');
  }

  // Jugadores que entran a la fase actual (null = desconocido todavía)
  let incoming: number | null = playerCount;

  config.phases.forEach((phase, index) => {
    const path = `phases[${index}]`;
    const prev: PhaseConfig | undefined = config.phases[index - 1];
    const isLast = index === config.phases.length - 1;

    // ── Secuencia de fases ──
    const allowed = ALLOWED_NEXT_PHASE[prev ? prev.type : 'START'];
    if (!allowed.includes(phase.type)) {
      error(
        `${path}.type`,
        prev
          ? `Después de una ${PHASE_LABEL[prev.type]} no puede ir una ${PHASE_LABEL[phase.type]}. ` +
              'Por ahora se admite: [grupos o liga] seguida de una eliminación.'
          : `La primera fase no puede ser una ${PHASE_LABEL[phase.type]}.`,
      );
    }

    if (phase.overrides?.tiebreakers && new Set(phase.overrides.tiebreakers).size !== phase.overrides.tiebreakers.length) {
      error(`${path}.overrides.tiebreakers`, 'Los criterios de desempate no se pueden repetir.');
    }
    if (phase.type === 'ELIMINACION' && phase.overrides?.setTiebreakMode === 'DRAW') {
      error(`${path}.overrides.setTiebreakMode`, 'En eliminación directa no se puede dejar empate como desempate.');
    }

    let summary: PhaseSummary;
    switch (phase.type) {
      case 'GRUPOS':
        summary = checkGroups(phase, index, path, incoming, isLast, error, warn);
        break;
      case 'TODOS_CONTRA_TODOS':
        summary = checkLeague(phase, index, path, incoming, isLast, error, warn);
        break;
      case 'ELIMINACION':
        summary = checkKnockout(phase, index, path, actual.autoKnockoutEntrants?.get(index) ?? incoming, prev, phases[index - 1], error, warn);
        break;
    }
    const phaseRules = resolveRules(config.rules, phase);
    const sets = effectiveBestOfSets(phaseRules);
    if (sets > 1) {
      summary.description = `${summary.description} · al mejor de ${sets} sets (${phaseRules.distance} car./set)`;
    }
    phases.push(summary);
    incoming = summary.qualifiers;
  });

  const counts = phases.map((p) => p.matchCount);
  const totalMatches = counts.every((c) => c !== null) ? counts.reduce<number>((s, c) => s + (c ?? 0), 0) : null;

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    summary: { playerCount, phases, totalMatches },
  };
}

/**
 * Validación para CREAR o EDITAR el formato (decidido por el dueño): un torneo se puede crear sin
 * inscritos y sin saber cuántos llegarán. Solo bloquea lo que está mal en el formato en sí (lo que se
 * detecta sin cantidad de jugadores); lo que falla únicamente con `playerCount` jugadores pasa a
 * advertencia (`deferred: true`). Generar el fixture y sortear un turno siguen bloqueando.
 * El resumen se calcula con `playerCount` (la cantidad de prueba o los inscritos).
 */
export function validateConfigForEditing(config: TournamentConfig, playerCount: number | null = null): ConfigValidation {
  const structural = validateTournamentConfig(config);
  if (playerCount === null) return structural;
  const full = validateTournamentConfig(config, playerCount);
  const key = (i: ConfigIssue) => `${i.path}\u0000${i.message}`;
  const structuralKeys = new Set(structural.errors.map(key));
  const deferred = full.errors.filter((e) => !structuralKeys.has(key(e))).map((e) => ({ ...e, deferred: true as const }));
  return {
    valid: structural.valid,
    errors: structural.errors,
    warnings: [...deferred, ...full.warnings],
    summary: full.summary,
  };
}

type Report = (path: string, message: string) => void;

function checkGroups(
  phase: GroupsPhase,
  index: number,
  path: string,
  incoming: number | null,
  isLast: boolean,
  error: Report,
  warn: Report,
): PhaseSummary {
  const q = phase.qualifiersPerGroup;
  const best = phase.bestRanked ?? null;
  const summary: PhaseSummary = {
    index,
    name: phase.name,
    type: phase.type,
    description: '',
    entrants: incoming,
    qualifiers: null,
    matchCount: null,
  };

  if (isLast) {
    if (q > 0 || best) {
      error(`${path}.qualifiersPerGroup`, 'Es la última fase: no hay a dónde clasificar. Pon 0 clasificados.');
    }
  } else if (q < 1) {
    error(`${path}.qualifiersPerGroup`, 'Debe clasificar al menos 1 jugador por grupo a la fase siguiente.');
  }
  if (best && best.position !== q + 1) {
    error(
      `${path}.bestRanked.position`,
      `Los "mejores" deben ser de la posición siguiente a los clasificados directos (${q + 1}º).`,
    );
  }

  const groupCount =
    phase.groups.mode === 'GROUP_COUNT' ? phase.groups.value : incoming !== null ? Math.ceil(incoming / phase.groups.value) : null;

  if (groupCount !== null) {
    summary.qualifiers = groupCount * q + (best?.count ?? 0);
    if (best && best.count >= groupCount) {
      error(`${path}.bestRanked.count`, `Con ${groupCount} grupos, los "mejores ${best.position}º" deben ser menos de ${groupCount}.`);
    }
  }

  if (incoming !== null && groupCount !== null) {
    const { sizes } = groupLayout(incoming, phase.groups);
    summary.groupSizes = sizes;
    const minSize = Math.min(...sizes);
    if (groupCount > incoming || minSize < MIN_GROUP_SIZE) {
      error(
        `${path}.groups`,
        `Con ${incoming} jugadores y ${groupCount} grupos quedarían grupos de ${minSize}. ` +
          `Cada grupo necesita al menos ${MIN_GROUP_SIZE} jugadores.`,
      );
    } else {
      if (q >= minSize) {
        error(`${path}.qualifiersPerGroup`, `En un grupo de ${minSize} no pueden clasificar ${q}.`);
      }
      if (best && best.position > minSize) {
        error(`${path}.bestRanked.position`, `Hay grupos de ${minSize}: no todos tienen ${best.position}º.`);
      }
      summary.matchCount = sizes.reduce((sum, n) => sum + roundRobinMatchCount(n, phase.legs), 0);
    }
    if (isLast && groupCount > 1) {
      warn(`${path}`, 'Sin fase final, cada grupo tendrá su propio ganador.');
    }
  }

  const sizesText = summary.groupSizes
    ? new Set(summary.groupSizes).size === 1
      ? `de ${summary.groupSizes[0]}`
      : `(${summary.groupSizes.join('-')})`
    : phase.groups.mode === 'PLAYERS_PER_GROUP'
      ? `de hasta ${phase.groups.value} jugadores`
      : '';
  const groupsText = groupCount !== null ? `${groupCount} ${groupCount === 1 ? 'grupo' : 'grupos'} ${sizesText}` : `grupos ${sizesText}`;
  const qualifiesText = isLast
    ? ''
    : ` · clasifican ${q} por grupo${best ? ` + ${best.count} mejores ${best.position}º` : ''}`;
  summary.description = `${groupsText.trim()} · ${legsText(phase.legs)}${qualifiesText}`;
  return summary;
}

function checkLeague(
  phase: LeaguePhase,
  index: number,
  path: string,
  incoming: number | null,
  isLast: boolean,
  error: Report,
  warn: Report,
): PhaseSummary {
  if (isLast && phase.qualifiers > 0) {
    error(`${path}.qualifiers`, 'Es la última fase: no hay a dónde clasificar. Pon 0 clasificados.');
  }
  if (!isLast && phase.qualifiers < 2) {
    error(`${path}.qualifiers`, 'Deben pasar al menos 2 jugadores a la fase siguiente.');
  }
  let matchCount: number | null = null;
  if (incoming !== null) {
    if (incoming < 2) error(`${path}`, 'Una liga necesita al menos 2 jugadores.');
    else if (incoming === 2) warn(`${path}`, 'Con 2 jugadores la liga es una sola partida.');
    if (!isLast && phase.qualifiers >= incoming) {
      error(`${path}.qualifiers`, `Con ${incoming} jugadores deben pasar menos de ${incoming}.`);
    }
    matchCount = roundRobinMatchCount(incoming, phase.legs);
  }
  return {
    index,
    name: phase.name,
    type: phase.type,
    description: `Todos contra todos · ${legsText(phase.legs)}${isLast ? '' : ` · pasan los ${phase.qualifiers} primeros`}`,
    entrants: incoming,
    qualifiers: isLast ? 0 : phase.qualifiers,
    matchCount,
  };
}

function checkKnockout(
  phase: KnockoutPhase,
  index: number,
  path: string,
  incoming: number | null,
  prev: PhaseConfig | undefined,
  prevSummary: PhaseSummary | undefined,
  error: Report,
  warn: Report,
): PhaseSummary {
  if (phase.overrides?.allowDraws === true) {
    error(`${path}.overrides.allowDraws`, 'En una eliminación no puede haber empate.');
  }

  const auto = phase.entrants === AUTO_ENTRANTS;
  let entrants: number | null;
  if (auto) {
    // Entran los que clasifiquen: el tamaño sale de la fase anterior (y se ajusta al generar el cuadro)
    if (!prev || prev.type !== 'GRUPOS') {
      error(`${path}.entrants`, '"Los que clasifiquen" solo se puede usar después de una fase de grupos.');
    }
    if (phase.pairing !== 'RANKED') {
      error(`${path}.pairing`, 'Con "los que clasifiquen" el cruce es por ranking (RANKED): 1º vs último clasificado.');
    }
    entrants = incoming;
  } else if (!prev) {
    if (phase.pairing !== 'SEEDED') {
      error(`${path}.pairing`, 'Si la eliminación es la primera fase, el cuadro se arma por siembra (SEEDED).');
    }
    if (phase.entrants != null && incoming !== null && phase.entrants !== incoming) {
      error(`${path}.entrants`, `Entran todos los inscritos (${incoming}); no hace falta indicar la cantidad.`);
    }
    entrants = incoming;
  } else {
    entrants = typeof phase.entrants === 'number' ? phase.entrants : null;
    if (entrants === null) {
      error(`${path}.entrants`, 'Indica cuántos jugadores entran a la eliminación.');
    } else if (incoming !== null && entrants !== incoming) {
      error(
        `${path}.entrants`,
        `La fase anterior clasifica ${incoming} jugadores pero la eliminación espera ${entrants}. Deben coincidir.`,
      );
    }
    if (phase.pairing === 'SEEDED') {
      error(`${path}.pairing`, 'Viniendo de otra fase, el cruce debe ser GROUP_CROSS (1A-2B) o RANKED (por ranking).');
    }
    if (prev.type === 'TODOS_CONTRA_TODOS' && phase.pairing === 'GROUP_CROSS') {
      error(`${path}.pairing`, 'Después de una liga el cruce es por ranking (RANKED): 1º vs último clasificado.');
    }
    if (prev.type === 'GRUPOS' && phase.pairing === 'GROUP_CROSS') {
      const groupCount = prevSummary?.groupSizes?.length ?? (prev.groups.mode === 'GROUP_COUNT' ? prev.groups.value : null);
      if (prev.qualifiersPerGroup !== 2 || prev.bestRanked) {
        error(
          `${path}.pairing`,
          'El cruce 1A-2B necesita exactamente 2 clasificados por grupo y sin "mejores terceros". Usa RANKED.',
        );
      } else if (groupCount === null) {
        warn(`${path}.pairing`, 'El cruce 1A-2B se comprobará al generar el fixture (depende de cuántos grupos salgan).');
      } else if (groupCount % 2 !== 0 || !isPowerOfTwo(groupCount * 2)) {
        error(
          `${path}.pairing`,
          `El cruce 1A-2B necesita 2, 4, 8 o 16 grupos (hay ${groupCount}). Usa RANKED para cruzar por ranking.`,
        );
      }
    }
  }

  if (entrants !== null && entrants < 2) {
    error(`${path}.entrants`, 'Una eliminación necesita al menos 2 jugadores.');
  }
  if (phase.thirdPlaceMatch && entrants !== null && entrants < 4) {
    error(`${path}.thirdPlaceMatch`, 'El partido por el tercer puesto necesita al menos 4 jugadores (semifinales).');
  }

  const summary: PhaseSummary = {
    index,
    name: phase.name,
    type: phase.type,
    description: auto ? 'Eliminación directa con los que clasifiquen' : 'Eliminación directa',
    entrants,
    qualifiers: null,
    matchCount: null,
    ...(auto ? { autoEntrants: true } : {}),
  };
  if (entrants !== null && entrants >= 2) {
    const size = nextPowerOfTwo(entrants);
    const byes = size - entrants;
    const rounds = bracketRoundNames(size, byes);
    summary.rounds = phase.thirdPlaceMatch && entrants >= 4 ? [...rounds.slice(0, -1), 'Tercer puesto', 'Final'] : rounds;
    summary.byes = byes;
    summary.matchCount = knockoutMatchCount(entrants, phase.thirdPlaceMatch);
    const adj = adjustmentRound(entrants);
    summary.description =
      `${auto ? `Entran los que clasifiquen (${entrants})` : `Eliminación de ${entrants}`}: ${rounds.join(' → ')}` +
      (byes && rounds.length > 1
        ? ` · ${adj.direct} ${adj.direct === 1 ? 'pasa directo' : 'pasan directo'} a ${knockoutRoundName(adj.nextRound)} y ` +
          `${adj.adjustmentPlayers} juegan la ronda de ajuste`
        : '') +
      (phase.thirdPlaceMatch ? ' · con tercer puesto' : '');
  }
  return summary;
}
