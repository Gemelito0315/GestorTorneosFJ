/**
 * Recalcula el estado derivado de un torneo (engine/tournament-state.ts) y lo aplica a la base:
 * jugadores de los lugares "por definir" y resultados automáticos (retiros, lugares vacantes).
 * Sin NestJS: lo usan MatchesService, TournamentsService y los seeds. Debe llamarse dentro de
 * una transacción, después de lockTournament().
 *
 * Nunca cambia los jugadores de una partida EN_JUEGO o FINALIZADA a mano: eso se devuelve como
 * conflicto y quien llama revierte la transacción (409 RESULT_LOCKED).
 */
import type { Prisma } from '../generated/prisma/client.js';
import type { PhaseSettings } from './engine/build-fixture.js';
import {
  type StateInput,
  type TournamentState,
  computeTournamentState,
  planSync,
} from './engine/tournament-state.js';

type Tx = Prisma.TransactionClient;

/** Lo mínimo que hace falta leer para calcular el estado (el detalle del torneo incluye esto y más). */
export const STATE_INCLUDE = {
  players: {
    select: {
      id: true,
      playerId: true,
      seed: true,
      targetPoints: true,
      withdrawnAt: true,
      player: { select: { name: true } },
    },
  },
  phases: {
    orderBy: { order: 'asc' },
    include: {
      groups: { orderBy: { name: 'asc' }, include: { players: { select: { tournamentPlayerId: true } } } },
      matches: { orderBy: [{ order: 'asc' }], include: { slots: true } },
      tiebreaks: { orderBy: { id: 'asc' } },
    },
  },
} as const satisfies Prisma.TournamentInclude;

/** Forma estructural mínima: sirve tanto para STATE_INCLUDE como para el include del detalle. */
export interface StateRow {
  players: { id: number; playerId: number; seed: number | null; withdrawnAt: Date | null; player: { name: string } }[];
  phases: {
    id: number;
    order: number;
    type: 'GRUPOS' | 'TODOS_CONTRA_TODOS' | 'ELIMINACION';
    settings: Prisma.JsonValue;
    groups: { id: number; name: string; players: { tournamentPlayerId: number }[] }[];
    matches: (Prisma.MatchGetPayload<object> & { slots: Prisma.MatchSlotGetPayload<object>[] })[];
    tiebreaks: { phaseId: number; groupId: number | null; playerIds: number[] }[];
  }[];
}

export function toStateInput(row: StateRow): StateInput {
  const playerOfEnrollment = new Map(row.players.map((p) => [p.id, p.playerId]));
  return {
    enrollments: row.players.map((p) => ({
      playerId: p.playerId,
      name: p.player.name,
      seed: p.seed,
      withdrawn: p.withdrawnAt !== null,
      withdrawnAt: p.withdrawnAt,
    })),
    phases: row.phases.map((ph) => ({
      id: ph.id,
      order: ph.order,
      type: ph.type,
      settings: ph.settings as unknown as PhaseSettings,
      groups: ph.groups.map((g) => ({
        id: g.id,
        name: g.name,
        playerIds: g.players.map((gp) => playerOfEnrollment.get(gp.tournamentPlayerId)!).filter((x) => x !== undefined),
      })),
    })),
    matches: row.phases.flatMap((ph) =>
      ph.matches.map((m) => ({
        id: m.id,
        phaseId: m.phaseId,
        groupId: m.groupId,
        order: m.order,
        round: m.round,
        status: m.status,
        startedAt: m.startedAt,
        playedAt: m.playedAt,
        outcome: m.outcome,
        isAutomatic: m.isAutomatic,
        playerAId: m.playerAId,
        playerBId: m.playerBId,
        winnerId: m.winnerId,
        caromsA: m.caromsA,
        caromsB: m.caromsB,
        innings: m.innings,
        highRunA: m.highRunA,
        highRunB: m.highRunB,
        slots: m.slots.map((s) => ({
          side: s.side,
          sourceType: s.sourceType,
          sourcePhaseId: s.sourcePhaseId,
          sourceGroupId: s.sourceGroupId,
          sourceMatchId: s.sourceMatchId,
          position: s.position,
          rank: s.rank,
        })),
      })),
    ),
    manualOrders: row.phases.flatMap((ph) =>
      ph.tiebreaks.map((t) => ({ phaseId: t.phaseId, groupId: t.groupId, playerIds: t.playerIds })),
    ),
  };
}

/** Bloquea la fila del torneo: los cambios de resultados de un torneo se aplican de a uno. */
export async function lockTournament(tx: Tx, tournamentId: number): Promise<void> {
  await tx.$queryRaw`SELECT id FROM tournaments WHERE id = ${tournamentId} FOR UPDATE`;
}

export interface SyncConflict {
  matchId: number;
  order: number | null;
  phaseName: string;
  roundName: string | null;
}

export interface SyncResult {
  state: TournamentState;
  conflicts: SyncConflict[];
  /** Partidas que cambiaron (jugadores o resultado automático). */
  changed: number;
}

export async function syncTournament(tx: Tx, tournamentId: number): Promise<SyncResult> {
  const row = await tx.tournament.findUniqueOrThrow({ where: { id: tournamentId }, include: STATE_INCLUDE });
  const input = toStateInput(row);
  const state = computeTournamentState(input);
  const plan = planSync(input, state);
  const byId = new Map(row.phases.flatMap((ph) => ph.matches.map((m) => [m.id, { m, phaseName: ph.name }] as const)));

  const conflicts = plan.conflicts.map((id) => {
    const { m, phaseName } = byId.get(id)!;
    return { matchId: id, order: m.order, phaseName, roundName: m.roundName };
  });
  if (conflicts.length) return { state, conflicts, changed: 0 };

  const now = new Date();
  for (const c of plan.changes) {
    const current = byId.get(c.matchId)!.m;
    const data: Prisma.MatchUncheckedUpdateInput = { ...c.players };
    if (c.result === 'SET_AUTO') {
      Object.assign(data, {
        status: 'FINALIZADA', outcome: c.auto.outcome, outcomeNote: c.auto.note, isAutomatic: true, winnerId: c.winnerId,
        caromsA: null, caromsB: null, innings: null, highRunA: null, highRunB: null, tiebreakA: null, tiebreakB: null,
        playedAt: current.playedAt ?? now,
      });
    } else if (c.result === 'CLEAR_AUTO') {
      // Ya no corresponde el resultado automático (p. ej. se corrigió quién llegaba a esta partida)
      Object.assign(data, { status: 'PENDIENTE', outcome: null, outcomeNote: null, isAutomatic: false, winnerId: null, playedAt: null });
    }
    await tx.match.update({ where: { id: c.matchId }, data });
  }
  return { state, conflicts, changed: plan.changes.length };
}

/** Texto para el 409 RESULT_LOCKED. */
export function conflictMessage(conflicts: SyncConflict[]): { message: string; details: string[] } {
  const details = conflicts.map((c) => `P${c.order ?? '?'} · ${c.roundName ?? c.phaseName}`);
  return {
    message:
      `No se puede: cambiaría quién juega ${conflicts.length === 1 ? 'una partida que ya se jugó o está en juego' : `${conflicts.length} partidas que ya se jugaron o están en juego`} ` +
      `(${details.join(', ')}). Anula primero esos resultados, empezando por el más reciente.`,
    details,
  };
}
