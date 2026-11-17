/**
 * Operaciones puras (inmutables) sobre el formato del torneo, usadas por el editor.
 * Cada función devuelve un TournamentConfig nuevo.
 */
import type {
  GroupsPhaseConfig,
  KnockoutPhaseConfig,
  LeaguePhaseConfig,
  PhaseConfig,
  PhaseType,
  Rules,
  RulesOverride,
  Tiebreaker,
  TournamentConfig,
} from '../../../../core/api/api.types';
import { defaultPhase } from '../../../tournaments/tournament-labels';

/** Cambios parciales a una fase (sin el `type`: para cambiar de tipo usa changePhaseType). */
export type PhasePatch = Partial<Omit<GroupsPhaseConfig, 'type'>> &
  Partial<Omit<LeaguePhaseConfig, 'type'>> &
  Partial<Omit<KnockoutPhaseConfig, 'type'>>;

export function updateRules(config: TournamentConfig, patch: Partial<Rules>): TournamentConfig {
  return { ...config, rules: { ...config.rules, ...patch } };
}

export function updatePhase(config: TournamentConfig, index: number, patch: PhasePatch): TournamentConfig {
  return {
    ...config,
    phases: config.phases.map((p, i) => (i === index ? ({ ...p, ...patch } as PhaseConfig) : p)),
  };
}

/** Cambia el tipo de una fase con valores por defecto del nuevo tipo (conserva el nombre). */
export function changePhaseType(config: TournamentConfig, index: number, type: PhaseType): TournamentConfig {
  const current = config.phases[index];
  if (current.type === type) return config;
  const next = defaultPhase(type, current.name);
  if (next.type === 'ELIMINACION' && index > 0) next.pairing = 'RANKED';
  return { ...config, phases: config.phases.map((p, i) => (i === index ? next : p)) };
}

export function addPhase(config: TournamentConfig): TournamentConfig {
  const last = config.phases.at(-1);
  const phase = defaultPhase('ELIMINACION');
  if (phase.type === 'ELIMINACION' && last) {
    phase.pairing = last.type === 'GRUPOS' && last.qualifiersPerGroup === 2 ? 'GROUP_CROSS' : 'RANKED';
  }
  return { ...config, phases: [...config.phases, phase] };
}

export function removePhase(config: TournamentConfig, index: number): TournamentConfig {
  if (config.phases.length <= 1) return config;
  return { ...config, phases: config.phases.filter((_, i) => i !== index) };
}

export function movePhase(config: TournamentConfig, index: number, direction: -1 | 1): TournamentConfig {
  return { ...config, phases: moveItem(config.phases, index, direction) };
}

/** Sobrescribe (o hereda, con `undefined`) una regla en una fase; limpia `overrides` si queda vacío. */
export function setOverride<K extends keyof RulesOverride>(
  config: TournamentConfig,
  index: number,
  key: K,
  value: RulesOverride[K] | undefined,
): TournamentConfig {
  const phase = config.phases[index];
  const overrides: RulesOverride = { ...phase.overrides };
  if (value === undefined) delete overrides[key];
  else overrides[key] = value;
  const clean = Object.keys(overrides).length ? overrides : undefined;
  return updatePhase(config, index, { overrides: clean });
}

export function moveTiebreaker(config: TournamentConfig, index: number, direction: -1 | 1): TournamentConfig {
  return updateRules(config, { tiebreakers: moveItem(config.rules.tiebreakers, index, direction) });
}

export function toggleTiebreaker(config: TournamentConfig, tiebreaker: Tiebreaker): TournamentConfig {
  const list = config.rules.tiebreakers;
  const next = list.includes(tiebreaker) ? list.filter((t) => t !== tiebreaker) : [...list, tiebreaker];
  return next.length ? updateRules(config, { tiebreakers: next }) : config; // siempre al menos uno
}

function moveItem<T>(items: readonly T[], index: number, direction: -1 | 1): T[] {
  const target = index + direction;
  if (target < 0 || target >= items.length) return [...items];
  const copy = [...items];
  [copy[index], copy[target]] = [copy[target], copy[index]];
  return copy;
}

/** Lee un número de un <input>; vacío → null. */
export function readNumber(event: Event): number | null {
  const raw = (event.target as HTMLInputElement).value.trim();
  if (raw === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) ? Math.trunc(n) : null;
}
