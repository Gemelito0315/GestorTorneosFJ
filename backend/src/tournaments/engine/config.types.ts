/**
 * Formato de un torneo (Tournament.config). Tipos puros, sin NestJS ni Prisma:
 * los usan el validador, el motor de fixture, el servicio y los seeds.
 * La forma se valida con TournamentConfigDto; la coherencia con validateTournamentConfig().
 */

export const PHASE_TYPES = ['GRUPOS', 'TODOS_CONTRA_TODOS', 'ELIMINACION'] as const;
export type PhaseType = (typeof PHASE_TYPES)[number];

/** Criterios de desempate (se aplican en el orden elegido). */
export const TIEBREAKERS = [
  'POINTS', // puntos
  'WINS', // partidas ganadas
  'HEAD_TO_HEAD', // enfrentamiento directo
  'GENERAL_AVERAGE', // promedio general (carambolas / entradas)
  'HIGH_RUN', // mayor serie
  'CAROM_DIFFERENCE', // carambolas a favor − en contra
] as const;
export type Tiebreaker = (typeof TIEBREAKERS)[number];

/** Cómo entran los jugadores a una eliminación. */
export const PAIRINGS = ['SEEDED', 'GROUP_CROSS', 'RANKED'] as const;
export type Pairing = (typeof PAIRINGS)[number];

export const GROUP_SIZING_MODES = ['GROUP_COUNT', 'PLAYERS_PER_GROUP'] as const;
export type GroupSizingMode = (typeof GROUP_SIZING_MODES)[number];

export interface Points {
  win: number;
  draw: number;
  loss: number;
}

/** Reglas de juego: generales del torneo, sobrescribibles por fase. */
export interface Rules {
  /** Carambolas para ganar. */
  distance: number;
  /** Límite de entradas (null = sin límite). */
  inningsLimit: number | null;
  allowDraws: boolean;
  points: Points;
  tiebreakers: Tiebreaker[];
  /** true = cada jugador puede tener su propia distancia (TournamentPlayer.targetPoints). */
  handicap: boolean;
  /**
   * Contrasalida: si la blanca llega a su distancia, la amarilla tiene una última entrada para igualar.
   * Sin valor = según la fase (sí en grupos y liga, no en eliminación); ver `hasEqualizingInning`.
   */
  equalizingInning?: boolean;
}

/** Contrasalida por defecto según el tipo de fase: sí en grupos y liga, no en eliminación. */
export const defaultEqualizingInning = (type: PhaseType) => type !== 'ELIMINACION';

/**
 * ¿La fase tiene contrasalida? Las fases guardadas antes de esta regla no tienen el dato
 * (Phase.settings.rules): se usa el valor por defecto de su tipo.
 */
export function hasEqualizingInning(rules: Partial<Rules>, type: PhaseType): boolean {
  return rules.equalizingInning ?? defaultEqualizingInning(type);
}

export type RulesOverride = Partial<Omit<Rules, 'points'>> & { points?: Partial<Points> };

interface PhaseBase {
  type: PhaseType;
  name: string;
  overrides?: RulesOverride;
}

export interface GroupsPhase extends PhaseBase {
  type: 'GRUPOS';
  /** Cantidad de grupos o jugadores por grupo. */
  groups: { mode: GroupSizingMode; value: number };
  /** 1 = solo ida, 2 = ida y vuelta. */
  legs: 1 | 2;
  /** Cuántos clasifican de cada grupo a la fase siguiente (0 si es la última fase). */
  qualifiersPerGroup: number;
  /** "Mejores terceros": de la posición `position`, clasifican los `count` mejores. */
  bestRanked?: { position: number; count: number } | null;
}

export interface LeaguePhase extends PhaseBase {
  type: 'TODOS_CONTRA_TODOS';
  legs: 1 | 2;
  /** Cuántos pasan a la fase siguiente (0 si es la última fase). */
  qualifiers: number;
}

/** `KnockoutPhase.entrants = 'AUTO'`: entran los que clasifiquen de la fase de grupos (ronda de ajuste si no es potencia de 2). */
export const AUTO_ENTRANTS = 'AUTO';

export interface KnockoutPhase extends PhaseBase {
  type: 'ELIMINACION';
  /**
   * Jugadores que entran. Obligatorio si viene de otra fase; si es la primera, son todos los inscritos.
   * 'AUTO' (solo después de GRUPOS con cruce RANKED) = los que clasifiquen: Σ por grupo de
   * min(clasificados por grupo, elegibles del grupo), más los mejores N.º.
   */
  entrants?: number | typeof AUTO_ENTRANTS | null;
  pairing: Pairing;
  thirdPlaceMatch: boolean;
}

export type PhaseConfig = GroupsPhase | LeaguePhase | KnockoutPhase;

export interface TournamentConfig {
  version: 1;
  rules: Rules;
  phases: PhaseConfig[];
}

/** Reglas efectivas de una fase (generales + sobrescrituras). En eliminación nunca hay empate. */
export function resolveRules(rules: Rules, phase: PhaseConfig): Rules {
  const o = phase.overrides ?? {};
  const resolved: Rules = {
    distance: o.distance ?? rules.distance,
    inningsLimit: o.inningsLimit !== undefined ? o.inningsLimit : rules.inningsLimit,
    allowDraws: o.allowDraws ?? rules.allowDraws,
    points: { ...rules.points, ...o.points },
    tiebreakers: o.tiebreakers ?? rules.tiebreakers,
    handicap: o.handicap ?? rules.handicap,
    equalizingInning: o.equalizingInning ?? rules.equalizingInning ?? defaultEqualizingInning(phase.type),
  };
  if (phase.type === 'ELIMINACION') resolved.allowDraws = false;
  return resolved;
}
