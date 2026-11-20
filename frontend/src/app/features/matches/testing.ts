/** Datos de prueba para los specs de partidas y tablas (no se usa en la app). */
import type { AdminMatchDetail, MatchSide, StandingRow, TournamentMatch } from '../../core/api/api.types';

export function side(id: number, name: string, over: Partial<MatchSide> = {}): MatchSide {
  return {
    player: { id, name, city: 'Bogotá', photoUrl: null },
    label: name,
    sourceType: 'PLAYER',
    sourceMatchId: null,
    target: 30,
    advantage: 0,
    withdrawn: false,
    ...over,
  };
}

export function makeMatch(over: Partial<TournamentMatch> = {}, result: Partial<TournamentMatch['result']> = {}): TournamentMatch {
  return {
    id: 1,
    order: 3,
    round: 1,
    roundName: 'Jornada 1',
    leg: null,
    groupId: 10,
    status: 'PENDIENTE',
    scheduledAt: null,
    startedAt: null,
    playedAt: null,
    venueName: null,
    tableNumber: null,
    updatedAt: '2026-11-20T00:00:00.000Z',
    a: side(1, 'José Pérez'),
    b: side(2, 'Martín Gómez'),
    ...over,
    result: {
      breakSide: null, caromsA: null, caromsB: null, inningsA: null, inningsB: null,
      highRunA: null, highRunB: null, highRunInningA: null, highRunInningB: null, tiebreakA: null, tiebreakB: null,
      winnerId: null, winnerSide: null, outcome: null, outcomeNote: null, isAutomatic: false, sheetPhotoUrl: null,
      ...result,
    },
  };
}

export function standing(playerId: number, name: string, over: Partial<StandingRow> = {}): StandingRow {
  return {
    playerId,
    player: { id: playerId, name, city: 'Bogotá', photoUrl: null },
    position: 1,
    played: 0, won: 0, drawn: 0, lost: 0, points: 0,
    caromsFor: 0, caromsAgainst: 0, caromDiff: 0, innings: 0, average: 0, highRun: 0, highRunInning: null, bestMatchAverage: 0,
    eligible: true, withdrawn: false, tieUnresolved: false, tieResolvedManually: false,
    qualification: null, qualificationConfirmed: false,
    ...over,
  };
}

export function adminMatch(over: Partial<AdminMatchDetail> = {}, rules: Partial<AdminMatchDetail['rules']> = {}): AdminMatchDetail {
  return {
    tournament: { id: 7, name: 'Copa', status: 'EN_CURSO' },
    phase: { id: 1, name: 'Fase final', type: 'ELIMINACION' },
    group: null,
    match: makeMatch({ groupId: null, roundName: 'Cuartos de final' }),
    rules: {
      distance: 30, handicap: false, inningsLimit: 50, allowDraws: false, equalizingInning: false,
      targetA: 30, targetB: 30, advantageA: 0, advantageB: 0,
      ...rules,
    },
    allowedActions: { schedule: true, enterResults: true },
    logs: [],
    ...over,
  };
}
