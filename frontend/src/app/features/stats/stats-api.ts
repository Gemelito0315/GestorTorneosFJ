import { environment } from '../../../environments/environment';
import type { PublicPlayer, TournamentStatus } from '../../core/api/api.types';

/**
 * Estadísticas de jugadores (solo lectura: se usan con httpResource). Mismos datos que el backend
 * (src/stats/dto/stats.dto.ts). Promedios, series y carambolas ya vienen sin W.O., retiros, ventaja
 * del hándicap ni tiros de desempate.
 */
export const playerStatsUrl = (id: number) => `${environment.apiUrl}/players/${id}/stats`;
export const playerMatchesUrl = (id: number) => `${environment.apiUrl}/players/${id}/matches`;
export const headToHeadUrl = (a: number, b: number) => `${environment.apiUrl}/players/${a}/head-to-head/${b}`;
export const RANKING_URL = `${environment.apiUrl}/stats/ranking`;

export interface StatLine {
  played: number;
  won: number;
  drawn: number;
  lost: number;
  winRate: number;
  playedWithStats: number;
  caroms: number;
  caromsAgainst: number;
  innings: number;
  average: number;
  highRun: number;
  /** Entrada de la mayor serie, la primera vez que la hizo (null sin serie o sin el dato). */
  highRunInning: number | null;
  /** Mejor promedio en una sola partida (promedio particular). */
  bestMatchAverage: number;
}

export interface MatchMark {
  matchId: number;
  average: number;
  caroms: number;
  innings: number;
  highRun: number;
  highRunInning: number | null;
  playedAt: string | null;
  tournament: { id: number; name: string };
  phaseName: string;
  roundName: string | null;
  opponent: PublicPlayer;
}

export type PlacementKind =
  | 'CAMPEON'
  | 'SUBCAMPEON'
  | 'TERCERO'
  | 'CUARTO'
  | 'ELIMINADO'
  | 'POSICION'
  | 'RETIRADO'
  | 'NO_SE_PRESENTO'
  | 'EN_COMPETENCIA';

export interface Placement {
  kind: PlacementKind;
  label: string;
  rank: number | null;
  decided: boolean;
  phaseName: string;
  roundName: string | null;
  groupName: string | null;
  position: number | null;
  withdrawn: boolean;
}

export interface PlayerTournament {
  id: number;
  name: string;
  status: Exclude<TournamentStatus, 'BORRADOR'>;
  startDate: string;
  endDate: string | null;
  placement: Placement | null;
  stats: StatLine;
  phases: { phaseId: number; name: string; type: string; stats: StatLine }[];
  bestMatch: MatchMark | null;
  highRunMatch: MatchMark | null;
}

export interface AveragePoint {
  tournamentId: number;
  name: string;
  startDate: string;
  average: number;
  innings: number;
}

export interface PlayerStats {
  player: PublicPlayer;
  overall: StatLine;
  titles: number;
  bestMatch: MatchMark | null;
  highRunMatch: MatchMark | null;
  tournaments: PlayerTournament[];
  averageByTournament: AveragePoint[];
}

export type MatchResult = 'G' | 'E' | 'P';
export type MatchEnding = 'NORMAL' | 'WO' | 'RETIRO' | 'DESEMPATE';

export interface HistoryItem {
  matchId: number;
  playedAt: string | null;
  tournament: { id: number; name: string };
  phaseName: string;
  roundName: string | null;
  groupName: string | null;
  opponent: PublicPlayer;
  result: MatchResult;
  ending: MatchEnding;
  note: string | null;
  caromsFor: number | null;
  caromsAgainst: number | null;
  innings: number | null;
  average: number | null;
  highRun: number | null;
  highRunInning: number | null;
  advantageFor: number;
  advantageAgainst: number;
  tiebreakFor: number | null;
  tiebreakAgainst: number | null;
}

export interface HeadToHead {
  a: { player: PublicPlayer; stats: StatLine };
  b: { player: PublicPlayer; stats: StatLine };
  played: number;
  draws: number;
}

export type RankingType = 'PROMEDIO' | 'PARTICULAR' | 'SERIE';

export interface RankingItem {
  position: number;
  player: PublicPlayer;
  average: number;
  caroms: number;
  innings: number;
  highRun: number;
  matches?: number;
  match?: MatchMark;
}

export interface RankingPage {
  type: RankingType;
  minMatches: number | null;
  items: RankingItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

// ─────────────── Etiquetas ───────────────

export const RESULT_LABELS: Record<MatchResult, string> = { G: 'Ganó', E: 'Empate', P: 'Perdió' };
export const RESULT_BADGE: Record<MatchResult, string> = { G: 'badge--success', E: 'badge--neutral', P: 'badge--danger' };

/** Cómo terminó (NORMAL no muestra etiqueta). */
export function endingLabel(item: Pick<HistoryItem, 'ending' | 'tiebreakFor' | 'tiebreakAgainst'>): string | null {
  switch (item.ending) {
    case 'WO':
      return 'W.O.';
    case 'RETIRO':
      return 'Retiro';
    case 'DESEMPATE':
      return `Desempate ${item.tiebreakFor ?? 0}–${item.tiebreakAgainst ?? 0}`;
    default:
      return null;
  }
}

export const PLACEMENT_BADGE: Record<PlacementKind, string> = {
  CAMPEON: 'badge--warning',
  SUBCAMPEON: 'badge--info',
  TERCERO: 'badge--info',
  CUARTO: 'badge--neutral',
  ELIMINADO: 'badge--neutral',
  POSICION: 'badge--neutral',
  RETIRADO: 'badge--danger',
  NO_SE_PRESENTO: 'badge--danger',
  EN_COMPETENCIA: 'badge--success',
};

/** Texto de la posición final; sin fixture: según el estado del torneo. */
export function placementText(t: Pick<PlayerTournament, 'placement' | 'status'>): string {
  if (t.placement) return t.placement.label;
  return t.status === 'PROGRAMADO' ? 'Por jugar' : 'Sin partidas';
}

/** "Fase de grupos · Grupo B · Jornada 2" / "Fase final · Semifinal". */
export function stageText(item: Pick<HistoryItem, 'phaseName' | 'groupName' | 'roundName'>): string {
  return [item.phaseName, item.groupName, item.roundName].filter(Boolean).join(' · ');
}

/** Lee un entero positivo de un query param ("2" → 2; "", "x", "-1" → null). */
export function positiveInt(value: string | null | undefined): number | null {
  const n = Number.parseInt(value ?? '', 10);
  return Number.isInteger(n) && n > 0 ? n : null;
}
