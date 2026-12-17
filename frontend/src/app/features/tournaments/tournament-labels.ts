import type {
  Pairing,
  PhaseConfig,
  PhaseType,
  SetTiebreakMode,
  Tiebreaker,
  TournamentStatus,
} from '../../core/api/api.types';

/** Textos en español para los valores del backend. */
export const STATUS_LABELS: Record<TournamentStatus, string> = {
  BORRADOR: 'Borrador',
  PROGRAMADO: 'Próximo',
  EN_CURSO: 'En curso',
  FINALIZADO: 'Finalizado',
};

export const STATUS_BADGE: Record<TournamentStatus, string> = {
  BORRADOR: 'badge--neutral',
  PROGRAMADO: 'badge--warning',
  EN_CURSO: 'badge--success',
  FINALIZADO: 'badge--neutral',
};

/** Verbo del botón para pasar a cada estado. */
export const TRANSITION_LABELS: Record<TournamentStatus, string> = {
  BORRADOR: 'Volver a borrador',
  PROGRAMADO: 'Publicar (próximo)',
  EN_CURSO: 'Iniciar torneo',
  FINALIZADO: 'Finalizar torneo',
};

export const PHASE_TYPE_LABELS: Record<PhaseType, string> = {
  GRUPOS: 'Fase de grupos',
  TODOS_CONTRA_TODOS: 'Liga (todos contra todos)',
  ELIMINACION: 'Eliminación directa',
};

export const PAIRING_LABELS: Record<Pairing, string> = {
  SEEDED: 'Por siembra (1 vs último)',
  GROUP_CROSS: 'Cruce de grupos (1A vs 2B)',
  RANKED: 'Por ranking de clasificados',
};

export const TIEBREAKER_LABELS: Record<Tiebreaker, string> = {
  POINTS: 'Puntos',
  WINS: 'Partidas ganadas',
  HEAD_TO_HEAD: 'Enfrentamiento directo',
  SET_DIFFERENCE: 'Diferencia de sets',
  GENERAL_AVERAGE: 'Promedio general',
  HIGH_RUN: 'Mayor serie',
  CAROM_DIFFERENCE: 'Diferencia de carambolas',
};

export const SET_FORMAT_OPTIONS: { value: number; label: string }[] = [
  { value: 1, label: 'Partida única' },
  { value: 3, label: 'Por sets · Mejor de 3 (gana 2)' },
  { value: 5, label: 'Por sets · Mejor de 5 (gana 3)' },
  { value: 7, label: 'Por sets · Mejor de 7 (gana 4)' },
];

export const SET_TIEBREAK_LABELS: Record<SetTiebreakMode, string> = {
  CHOICE: 'Elegir al momento (set extra, penaltis o empate)',
  EXTRA_SET: 'Jugar un set más',
  PENALTIES: 'Tiros de salida ("penaltis")',
  DRAW: 'Dejar empate (solo suma punto en tabla)',
};
export const SET_TIEBREAK_MODES = Object.keys(SET_TIEBREAK_LABELS) as SetTiebreakMode[];

export const ALL_TIEBREAKERS = Object.keys(TIEBREAKER_LABELS) as Tiebreaker[];

/** Fase nueva con valores razonables para su tipo (el nombre se conserva si se cambia de tipo). */
export function defaultPhase(type: PhaseType, name?: string): PhaseConfig {
  switch (type) {
    case 'GRUPOS':
      return {
        type,
        name: name ?? 'Fase de grupos',
        groups: { mode: 'GROUP_COUNT', value: 4 },
        legs: 1,
        qualifiersPerGroup: 2,
        bestRanked: null,
      };
    case 'TODOS_CONTRA_TODOS':
      return { type, name: name ?? 'Liga', legs: 1, qualifiers: 0 };
    case 'ELIMINACION':
      return { type, name: name ?? 'Fase final', entrants: null, pairing: 'SEEDED', thirdPlaceMatch: false };
  }
}

/** Formatea "2026-12-05" → "5 dic 2026" sin depender de la zona horaria. */
export function formatDate(iso: string | null): string {
  if (!iso) return '';
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  const months = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  return `${d} ${months[m - 1]} ${y}`;
}

export function formatDateRange(start: string, end: string | null): string {
  return end && end !== start ? `${formatDate(start)} – ${formatDate(end)}` : formatDate(start);
}
