/**
 * Recalcula el estado derivado de un torneo (engine/tournament-state.ts) y lo aplica a la base:
 * jugadores de los lugares "por definir", resultados automáticos (retiros, lugares vacantes) y la
 * posición final de cada inscrito (TournamentPlayer.placement).
 * Sin NestJS: lo usan MatchesService, TournamentsService y los seeds. Debe llamarse dentro de
 * una transacción, después de lockTournament().
 *
 * Nunca cambia los jugadores de una partida EN_JUEGO o FINALIZADA a mano: eso se devuelve como
 * conflicto y quien llama revierte la transacción (409 RESULT_LOCKED).
 */
import { Prisma } from '../generated/prisma/client.js';
import type { PhaseSettings } from './engine/build-fixture.js';
import { computePlacements, samePlacement } from './engine/placement.js';
import {
  type StateInput,
  type TournamentState,
  computeTournamentState,
  planSync,
} from './engine/tournament-state.js';

type Tx = Prisma.TransactionClient;

/**
 * Lee lo que hace falta para calcular el estado, con consultas SECUENCIALES y planas.
 *
 * No se usa un único `include` anidado a propósito: dentro de una transacción interactiva, Prisma 7
 * resuelve las relaciones hermanas (jugadores, fases → grupos/partidas/desempates) en paralelo sobre
 * la única conexión de la transacción, y `pg` avisa "Calling client.query() when the client is
 * already executing a query" (en pg@9 será un error). Cada consulta de aquí tiene como mucho una
 * relación encadenada, así que se ejecuta de a una.
 */
export async function loadStateRow(tx: Tx, tournamentId: number) {
  await tx.tournament.findUniqueOrThrow({ where: { id: tournamentId }, select: { id: true } });
  const players = await tx.tournamentPlayer.findMany({
    where: { tournamentId },
    select: {
      id: true, playerId: true, seed: true, targetPoints: true, withdrawnAt: true, checkInStatus: true, placement: true, placementRank: true,
      player: { select: { name: true } },
    },
  });
  const phases = await tx.phase.findMany({ where: { tournamentId }, orderBy: { order: 'asc' } });
  const groups = await tx.group.findMany({
    where: { phase: { tournamentId } },
    orderBy: [{ number: { sort: 'asc', nulls: 'last' } }, { name: 'asc' }],
    include: { players: { select: { tournamentPlayerId: true } } },
  });
  const matches = await tx.match.findMany({
    where: { phase: { tournamentId } },
    orderBy: [{ order: 'asc' }, { id: 'asc' }],
    include: { slots: true },
  });
  const tiebreaks = await tx.standingTiebreak.findMany({ where: { phase: { tournamentId } }, orderBy: { id: 'asc' } });

  return {
    players,
    phases: phases.map((ph) => ({
      ...ph,
      groups: groups.filter((g) => g.phaseId === ph.id),
      matches: matches.filter((m) => m.phaseId === ph.id),
      tiebreaks: tiebreaks.filter((t) => t.phaseId === ph.id),
    })),
  } satisfies StateRow;
}

/** Forma estructural mínima: sirve tanto para loadStateRow() como para el include del detalle. */
export interface StateRow {
  players: {
    id: number;
    playerId: number;
    seed: number | null;
    withdrawnAt: Date | null;
    /** Check-in: AUSENTE = no se presentó (W.O. automáticos a sus rivales). */
    checkInStatus: 'PENDIENTE' | 'PRESENTE' | 'AUSENTE';
    player: { name: string };
    /** Solo en loadStateRow (para escribir la posición final solo si cambió). */
    placement?: Prisma.JsonValue;
    placementRank?: number | null;
  }[];
  phases: {
    id: number;
    name: string;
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
      absent: p.checkInStatus === 'AUSENTE',
    })),
    phases: row.phases.map((ph) => ({
      id: ph.id,
      name: ph.name,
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
        roundName: m.roundName,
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
        inningsA: m.inningsA,
        inningsB: m.inningsB,
        highRunA: m.highRunA,
        highRunB: m.highRunB,
        highRunInningA: m.highRunInningA,
        highRunInningB: m.highRunInningB,
        setsA: m.setsA,
        setsB: m.setsB,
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
  const row = await loadStateRow(tx, tournamentId);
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
        caromsA: null, caromsB: null, inningsA: null, inningsB: null, highRunA: null, highRunB: null,
        highRunInningA: null, highRunInningB: null, breakSide: null, tiebreakA: null, tiebreakB: null,
        setsA: null, setsB: null, setTiebreakAction: null,
        playedAt: current.playedAt ?? now,
      });
      await tx.matchSet.deleteMany({ where: { matchId: c.matchId } });
    } else if (c.result === 'CLEAR_AUTO') {
      // Ya no corresponde el resultado automático (p. ej. se corrigió quién llegaba a esta partida)
      Object.assign(data, {
        status: 'PENDIENTE', outcome: null, outcomeNote: null, isAutomatic: false, winnerId: null,
        setsA: null, setsB: null, setTiebreakAction: null, playedAt: null,
      });
      await tx.matchSet.deleteMany({ where: { matchId: c.matchId } });
    }
    await tx.match.update({ where: { id: c.matchId }, data });
  }
  await writePlacements(tx, row, input, state);
  return { state, conflicts, changed: plan.changes.length };
}

/**
 * Posición final / fase alcanzada de cada inscrito (PRECALCULADA en TournamentPlayer.placement).
 * El estado ya incluye los resultados automáticos que se acaban de aplicar. Solo escribe las filas
 * que cambian, una por una (estamos dentro de la transacción: nada en paralelo).
 */
async function writePlacements(tx: Tx, row: StateRow, input: StateInput, state: TournamentState): Promise<void> {
  const placements = computePlacements(input, state);
  for (const p of row.players) {
    const next = placements.get(p.playerId) ?? null;
    if (samePlacement(p.placement, next) && (p.placementRank ?? null) === (next?.rank ?? null)) continue;
    await tx.tournamentPlayer.update({
      where: { id: p.id },
      data: {
        placement: next ? (next as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
        placementRank: next?.rank ?? null,
      },
    });
  }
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
