/**
 * Operaciones sobre partidas: programar, en juego, cargar/corregir/anular resultados, W.O.,
 * retiros y desempates manuales. Sin NestJS: las usan MatchesService y el seed de resultados
 * (así los datos de ejemplo pasan por las mismas validaciones). Cada una debe correr dentro de
 * una transacción; si lanza MatchOpError, quien llama revierte la transacción.
 */
import { ErrorCode } from '../common/errors/error-codes.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { PhaseSettings } from '../tournaments/engine/build-fixture.js';
import {
  effectiveSetTiebreakMode,
  hasEqualizingInning,
  isSetsMatch,
} from '../tournaments/engine/config.types.js';
import {
  type ResultInput,
  type SetMatchInput,
  type Side,
  evaluateResult,
  evaluateSetMatch,
  matchContext,
  setMatchContext,
} from '../tournaments/engine/match-result.js';
import { playerSetKey } from '../tournaments/engine/standings.js';
import { computeTournamentState } from '../tournaments/engine/tournament-state.js';
import { type TournamentAction, type TournamentStatus, checkAction } from '../tournaments/engine/tournament-policy.js';
import {
  conflictMessage,
  loadStateRow,
  lockTournament,
  syncTournament,
  toStateInput,
} from '../tournaments/tournament-sync.js';

type Tx = Prisma.TransactionClient;

/** Error de negocio; MatchesService lo traduce a la excepción HTTP equivalente. */
export class MatchOpError extends Error {
  constructor(
    readonly status: 400 | 404 | 409,
    readonly code: string,
    message: string,
    readonly details?: string[],
  ) {
    super(message);
  }
}

const RESULT_FIELDS = {
  status: true, outcome: true, outcomeNote: true, winnerId: true,
  breakSide: true, caromsA: true, caromsB: true, inningsA: true, inningsB: true,
  highRunA: true, highRunB: true, highRunInningA: true, highRunInningB: true, tiebreakA: true, tiebreakB: true,
  setsA: true, setsB: true, setTiebreakAction: true,
} as const;

const CLEAR_RESULT = {
  breakSide: null, caromsA: null, caromsB: null, inningsA: null, inningsB: null,
  highRunA: null, highRunB: null, highRunInningA: null, highRunInningB: null,
  tiebreakA: null, tiebreakB: null, setsA: null, setsB: null, setTiebreakAction: null,
  winnerId: null, outcome: null, outcomeNote: null, isAutomatic: false, playedAt: null,
} as const;

// ─────────────────────────── Carga de la partida ───────────────────────────

async function loadMatch(tx: Tx, matchId: number) {
  const m = await tx.match.findUnique({
    where: { id: matchId },
    include: { phase: { select: { id: true, order: true, name: true, type: true, settings: true, tournamentId: true, tournament: { select: { status: true, venues: true } } } } },
  });
  if (!m) throw new MatchOpError(404, ErrorCode.NOT_FOUND, `No existe una partida con id ${matchId}.`);
  return m;
}
type LoadedMatch = Awaited<ReturnType<typeof loadMatch>>;

function assertPolicy(action: TournamentAction, status: TournamentStatus) {
  const v = checkAction(action, status);
  if (v) throw new MatchOpError(409, v.code, v.message);
}

/** Bloquea el torneo de la partida y vuelve a leerla (ya con el lock tomado). */
async function lockAndLoad(tx: Tx, matchId: number, action: TournamentAction): Promise<LoadedMatch> {
  const first = await loadMatch(tx, matchId);
  await lockTournament(tx, first.phase.tournamentId);
  const m = await loadMatch(tx, matchId);
  assertPolicy(action, m.phase.tournament.status);
  return m;
}

function assertPlayersKnown(m: LoadedMatch) {
  if (m.playerAId === null || m.playerBId === null) {
    throw new MatchOpError(409, ErrorCode.MATCH_NOT_READY, 'Todavía no se sabe quién juega esta partida.');
  }
}

/** Sede configurada del torneo (Tournament.venues). */
interface VenueRef {
  name: string;
  tableCount: number;
}

const venuesOf = (m: LoadedMatch): VenueRef[] => (Array.isArray(m.phase.tournament.venues) ? (m.phase.tournament.venues as unknown as VenueRef[]) : []);
const sameName = (a: string, b: string) => a.localeCompare(b, 'es', { sensitivity: 'accent' }) === 0;

/**
 * Sede en la que se juega: la de la partida o, si el torneo tiene una sola sede, esa.
 * La clave sirve para comparar mesas: la mesa 1 de una sede no es la mesa 1 de otra.
 */
function venueKey(venueName: string | null, venues: VenueRef[]): string {
  const name = venueName ?? (venues.length === 1 ? venues[0].name : '');
  return name.toLocaleLowerCase('es');
}

/** Con sedes configuradas: la sede debe ser una de ellas y la mesa no puede pasar de sus mesas. */
function assertVenueTable(venues: VenueRef[], venueName: string | null, tableNumber: number | null) {
  if (!venues.length) return;
  const venue = venueName !== null ? venues.find((v) => sameName(v.name, venueName)) : venues.length === 1 ? venues[0] : undefined;
  if (venueName !== null && !venue) {
    throw new MatchOpError(400, ErrorCode.VALIDATION_ERROR, `La sede "${venueName}" no está entre las sedes del torneo.`);
  }
  if (venue && tableNumber !== null && tableNumber > venue.tableCount) {
    throw new MatchOpError(400, ErrorCode.VALIDATION_ERROR, `${venue.name} tiene ${venue.tableCount} mesas: no existe la mesa ${tableNumber}.`);
  }
}

function assertNotAutomatic(m: LoadedMatch) {
  if (m.isAutomatic && m.status === 'FINALIZADA') {
    throw new MatchOpError(
      409,
      ErrorCode.AUTOMATIC_RESULT,
      `Esta partida tiene un resultado automático (${m.outcomeNote ?? m.outcome}). Se recalcula solo; no se puede editar.`,
    );
  }
}

async function log(
  tx: Tx,
  matchId: number,
  userId: number | null,
  action: 'CARGA' | 'CORRECCION' | 'WO' | 'ANULACION' | 'PROGRAMACION' | 'ESTADO',
  before: object | null,
  after: object | null,
  note: string | null = null,
) {
  await tx.matchResultLog.create({
    data: {
      matchId,
      userId,
      action,
      before: (before ?? undefined) as Prisma.InputJsonValue | undefined,
      after: (after ?? undefined) as Prisma.InputJsonValue | undefined,
      note,
    },
  });
}

const pickResult = (m: Record<string, unknown>) =>
  Object.fromEntries(Object.keys(RESULT_FIELDS).map((k) => [k, m[k] ?? null]));

/** Recalcula el torneo; si cambiaría partidas ya jugadas, lanza 409 (la transacción se revierte). */
async function syncOrThrow(tx: Tx, tournamentId: number) {
  const result = await syncTournament(tx, tournamentId);
  if (result.conflicts.length) {
    const { message, details } = conflictMessage(result.conflicts);
    throw new MatchOpError(409, ErrorCode.RESULT_LOCKED, message, details);
  }
  return result;
}

/** Reglas efectivas de la partida (con la distancia de cada jugador si hay hándicap). */
async function contextFor(tx: Tx, m: LoadedMatch) {
  const settings = m.phase.settings as unknown as PhaseSettings;
  const enrollments = await tx.tournamentPlayer.findMany({
    where: { tournamentId: m.phase.tournamentId, playerId: { in: [m.playerAId ?? -1, m.playerBId ?? -1] } },
    select: { playerId: true, targetPoints: true },
  });
  const own = (id: number | null) => enrollments.find((e) => e.playerId === id)?.targetPoints ?? null;
  const eq = hasEqualizingInning(settings.rules, m.phase.type);
  return {
    settings,
    ctx: matchContext(settings.rules, own(m.playerAId), own(m.playerBId), eq),
    setsCtx: {
      ...setMatchContext(settings.rules, own(m.playerAId), own(m.playerBId), eq),
      setTiebreakMode: effectiveSetTiebreakMode(settings.rules, m.phase.type),
    },
  };
}

/** Verifica que la mesa y los jugadores no estén ya en otra partida EN_JUEGO del mismo torneo. */
async function assertTableAndPlayersFree(tx: Tx, m: LoadedMatch) {
  const tournamentId = m.phase.tournamentId;
  const live = await tx.match.findMany({
    where: { phase: { tournamentId }, status: 'EN_JUEGO', id: { not: m.id } },
    select: { order: true, tableNumber: true, venueName: true, playerAId: true, playerBId: true, phase: { select: { name: true } } },
  });
  if (m.tableNumber !== null) {
    const venues = venuesOf(m);
    const key = venueKey(m.venueName, venues);
    const busy = live.find((x) => x.tableNumber === m.tableNumber && venueKey(x.venueName, venues) === key);
    if (busy) {
      const where = m.venueName ? ` de ${m.venueName}` : '';
      throw new MatchOpError(409, ErrorCode.TABLE_BUSY, `La mesa ${m.tableNumber}${where} está ocupada por P${busy.order} (${busy.phase.name}).`);
    }
  }
  const players = [m.playerAId, m.playerBId];
  const clash = live.find((x) => players.includes(x.playerAId) || players.includes(x.playerBId));
  if (clash) {
    throw new MatchOpError(409, ErrorCode.PLAYER_BUSY, `Uno de los jugadores ya está en juego en P${clash.order} (${clash.phase.name}).`);
  }
}

// ─────────────────────────── Programación y estado ───────────────────────────

export interface ScheduleInput {
  scheduledAt?: Date | null;
  tableNumber?: number | null;
  venueName?: string | null;
}

export async function scheduleMatch(tx: Tx, matchId: number, input: ScheduleInput, userId: number | null) {
  const m = await lockAndLoad(tx, matchId, 'scheduleMatches');
  assertVenueTable(
    venuesOf(m),
    input.venueName !== undefined ? input.venueName : m.venueName,
    input.tableNumber !== undefined ? input.tableNumber : m.tableNumber,
  );
  const before = { scheduledAt: m.scheduledAt, tableNumber: m.tableNumber, venueName: m.venueName };
  const updated = await tx.match.update({
    where: { id: matchId },
    data: { scheduledAt: input.scheduledAt, tableNumber: input.tableNumber, venueName: input.venueName },
    select: { scheduledAt: true, tableNumber: true, venueName: true },
  });
  await log(tx, matchId, userId, 'PROGRAMACION', before, updated);
}

export async function setMatchStatus(tx: Tx, matchId: number, status: 'EN_JUEGO' | 'PENDIENTE', userId: number | null) {
  const m = await lockAndLoad(tx, matchId, 'enterResults');
  if (status === 'EN_JUEGO') {
    if (m.status !== 'PENDIENTE') {
      throw new MatchOpError(409, ErrorCode.INVALID_STATE, 'Solo una partida pendiente se puede poner en juego.');
    }
    // Una partida de "Clasificado nº k" / "1º Grupo A"… no tiene jugadores hasta que su origen se
    // decide (la fase anterior terminó y sin empates pendientes): esto también bloquea el cuadro.
    assertPlayersKnown(m);
    await assertTableAndPlayersFree(tx, m);
    await tx.match.update({ where: { id: matchId }, data: { status: 'EN_JUEGO', startedAt: new Date() } });
  } else {
    if (m.status !== 'EN_JUEGO') {
      throw new MatchOpError(409, ErrorCode.INVALID_STATE, 'Solo una partida en juego puede volver a pendiente.');
    }
    await tx.match.update({ where: { id: matchId }, data: { status: 'PENDIENTE', startedAt: null } });
  }
  await log(tx, matchId, userId, 'ESTADO', { status: m.status }, { status });
}

// ─────────────────────────── Resultados ───────────────────────────

export interface SaveResultOptions {
  userId: number | null;
  /** updatedAt que vio quien carga: si otro lo cambió mientras tanto, 409 STALE_MATCH. */
  expectedUpdatedAt?: Date | null;
  playedAt?: Date;
}

export async function saveResult(tx: Tx, matchId: number, input: ResultInput, opts: SaveResultOptions) {
  const m = await lockAndLoad(tx, matchId, 'enterResults');
  assertPlayersKnown(m);
  assertNotAutomatic(m);
  assertFresh(m, opts.expectedUpdatedAt);

  const { settings, ctx } = await contextFor(tx, m);
  if (isSetsMatch(settings.rules)) {
    throw new MatchOpError(400, ErrorCode.INVALID_RESULT, 'Esta fase se juega por sets: registra el resultado por sets.');
  }
  const evaluation = evaluateResult(input, ctx);
  if (!evaluation.valid) {
    throw new MatchOpError(
      400,
      ErrorCode.INVALID_RESULT,
      evaluation.errors[0]?.message ?? 'El resultado no es válido.',
      evaluation.errors.map((e) => `${e.field}: ${e.message}`),
    );
  }

  const isCorrection = m.status === 'FINALIZADA';
  const winnerId = evaluation.winnerSide === 'A' ? m.playerAId : evaluation.winnerSide === 'B' ? m.playerBId : null;
  const data = {
    status: 'FINALIZADA' as const,
    outcome: 'NORMAL' as const,
    outcomeNote: null,
    isAutomatic: false,
    breakSide: input.breakSide,
    caromsA: input.caromsA,
    caromsB: input.caromsB,
    inningsA: input.inningsA,
    inningsB: input.inningsB,
    highRunA: input.highRunA,
    highRunB: input.highRunB,
    highRunInningA: input.highRunA > 0 ? (input.highRunInningA ?? null) : null,
    highRunInningB: input.highRunB > 0 ? (input.highRunInningB ?? null) : null,
    tiebreakA: evaluation.decidedBy === 'DESEMPATE' ? input.tiebreakA! : null,
    tiebreakB: evaluation.decidedBy === 'DESEMPATE' ? input.tiebreakB! : null,
    winnerId,
    playedAt: isCorrection ? (m.playedAt ?? opts.playedAt ?? new Date()) : (opts.playedAt ?? new Date()),
  };
  await tx.match.update({ where: { id: matchId }, data });
  await log(tx, matchId, opts.userId, isCorrection ? 'CORRECCION' : 'CARGA', isCorrection ? pickResult(m) : null, pickResult(data));
  await syncOrThrow(tx, m.phase.tournamentId);
  return evaluation;
}

/** Guarda sets parciales (mientras la partida queda EN_JUEGO) o el resultado completo por sets. */
export async function saveSetsResult(tx: Tx, matchId: number, input: SetMatchInput, opts: SaveResultOptions) {
  const m = await lockAndLoad(tx, matchId, 'enterResults');
  assertPlayersKnown(m);
  assertNotAutomatic(m);
  assertFresh(m, opts.expectedUpdatedAt);

  const { settings, setsCtx } = await contextFor(tx, m);
  if (!isSetsMatch(settings.rules)) {
    throw new MatchOpError(400, ErrorCode.INVALID_RESULT, 'Esta fase es de partida única, no por sets.');
  }

  const evaluation = evaluateSetMatch(input, setsCtx);
  if (!evaluation.valid) {
    throw new MatchOpError(
      400,
      ErrorCode.INVALID_RESULT,
      evaluation.errors[0]?.message ?? 'El resultado por sets no es válido.',
      evaluation.errors.map((e) => `${e.field}: ${e.message}`),
    );
  }

  const isCorrection = m.status === 'FINALIZADA';
  if (isCorrection && !evaluation.complete) {
    throw new MatchOpError(
      409,
      ErrorCode.INVALID_STATE,
      'Esta partida ya finalizó: completa los sets o anula el resultado antes de dejarla en juego.',
    );
  }
  if (m.status === 'PENDIENTE' && !evaluation.complete) {
    await assertTableAndPlayersFree(tx, m);
  }

  const now = new Date();
  const winnerId = evaluation.winnerSide === 'A' ? m.playerAId : evaluation.winnerSide === 'B' ? m.playerBId : null;

  // Consultas secuenciales dentro de la transacción (pg no admite paralelo en una misma tx)
  await tx.matchSet.deleteMany({ where: { matchId } });
  await tx.matchSet.createMany({
    data: input.sets.map((s, idx) => {
      const ev = evaluation.sets[idx].evaluation;
      const setWinnerId = ev.winnerSide === 'A' ? m.playerAId : ev.winnerSide === 'B' ? m.playerBId : null;
      return {
        matchId,
        setNumber: s.setNumber,
        breakSide: s.breakSide,
        caromsA: s.caromsA,
        caromsB: s.caromsB,
        inningsA: s.inningsA,
        inningsB: s.inningsB,
        highRunA: s.highRunA,
        highRunB: s.highRunB,
        highRunInningA: s.highRunA > 0 ? (s.highRunInningA ?? null) : null,
        highRunInningB: s.highRunB > 0 ? (s.highRunInningB ?? null) : null,
        tiebreakA: ev.decidedBy === 'DESEMPATE' ? (s.tiebreakA ?? null) : null,
        tiebreakB: ev.decidedBy === 'DESEMPATE' ? (s.tiebreakB ?? null) : null,
        winnerId: setWinnerId,
      };
    }),
  });

  const data = {
    status: evaluation.complete ? ('FINALIZADA' as const) : ('EN_JUEGO' as const),
    outcome: evaluation.complete ? ('NORMAL' as const) : null,
    outcomeNote: null,
    isAutomatic: false,
    breakSide: input.sets[0].breakSide,
    caromsA: evaluation.caromsA,
    caromsB: evaluation.caromsB,
    inningsA: evaluation.inningsA,
    inningsB: evaluation.inningsB,
    highRunA: evaluation.highRunA,
    highRunB: evaluation.highRunB,
    highRunInningA: evaluation.highRunInningA,
    highRunInningB: evaluation.highRunInningB,
    setsA: evaluation.setsA,
    setsB: evaluation.setsB,
    setTiebreakAction: evaluation.resolvedTiebreakAction,
    tiebreakA: evaluation.resolvedTiebreakAction === 'PENALTIES' ? (input.tiebreakA ?? null) : null,
    tiebreakB: evaluation.resolvedTiebreakAction === 'PENALTIES' ? (input.tiebreakB ?? null) : null,
    winnerId: evaluation.complete ? winnerId : null,
    startedAt: m.startedAt ?? now,
    playedAt: evaluation.complete ? (isCorrection ? (m.playedAt ?? opts.playedAt ?? now) : (opts.playedAt ?? now)) : null,
  };

  await tx.match.update({ where: { id: matchId }, data });
  await log(
    tx,
    matchId,
    opts.userId,
    isCorrection ? 'CORRECCION' : 'CARGA',
    isCorrection ? pickResult(m) : null,
    pickResult(data),
    evaluation.complete ? null : `Progreso parcial (${evaluation.setsA}-${evaluation.setsB})`,
  );
  if (evaluation.complete) {
    await syncOrThrow(tx, m.phase.tournamentId);
  }
  return evaluation;
}

export async function recordWalkover(
  tx: Tx,
  matchId: number,
  input: { winnerSide: Side; note?: string | null },
  opts: Omit<SaveResultOptions, 'playedAt'>,
) {
  const m = await lockAndLoad(tx, matchId, 'enterResults');
  assertPlayersKnown(m);
  assertNotAutomatic(m);
  assertFresh(m, opts.expectedUpdatedAt);
  const data = {
    ...CLEAR_RESULT,
    status: 'FINALIZADA' as const,
    outcome: 'WO' as const,
    outcomeNote: input.note?.trim() || null,
    winnerId: input.winnerSide === 'A' ? m.playerAId : m.playerBId,
    playedAt: m.playedAt ?? new Date(),
  };
  await tx.matchSet.deleteMany({ where: { matchId } });
  await tx.match.update({ where: { id: matchId }, data });
  await log(tx, matchId, opts.userId, 'WO', m.status === 'FINALIZADA' ? pickResult(m) : null, pickResult(data), data.outcomeNote);
  await syncOrThrow(tx, m.phase.tournamentId);
}

/** Anula un resultado cargado a mano: la partida vuelve a PENDIENTE. */
export async function annulResult(tx: Tx, matchId: number, opts: { userId: number | null; note?: string | null }) {
  const m = await lockAndLoad(tx, matchId, 'enterResults');
  assertNotAutomatic(m);
  if (m.status !== 'FINALIZADA' && m.status !== 'EN_JUEGO') {
    throw new MatchOpError(409, ErrorCode.INVALID_STATE, 'Esta partida no tiene un resultado para anular.');
  }
  await tx.matchSet.deleteMany({ where: { matchId } });
  await tx.match.update({ where: { id: matchId }, data: { ...CLEAR_RESULT, status: 'PENDIENTE', startedAt: null } });
  await log(tx, matchId, opts.userId, 'ANULACION', pickResult(m), null, opts.note?.trim() || null);
  await syncOrThrow(tx, m.phase.tournamentId);
}

function assertFresh(m: LoadedMatch, expected: Date | null | undefined) {
  if (expected && m.updatedAt.getTime() !== expected.getTime()) {
    throw new MatchOpError(
      409,
      ErrorCode.STALE_MATCH,
      'Otra persona modificó esta partida mientras la editabas. Recarga para ver los datos actuales.',
    );
  }
}

// ─────────────────────────── Retiros ───────────────────────────

async function lockTournamentFor(tx: Tx, tournamentId: number, action: TournamentAction) {
  await lockTournament(tx, tournamentId);
  const t = await tx.tournament.findUnique({ where: { id: tournamentId }, select: { status: true } });
  if (!t) throw new MatchOpError(404, ErrorCode.NOT_FOUND, `No existe un torneo con id ${tournamentId}.`);
  assertPolicy(action, t.status);
}

async function enrollmentOrThrow(tx: Tx, tournamentId: number, enrollmentId: number) {
  const e = await tx.tournamentPlayer.findFirst({
    where: { id: enrollmentId, tournamentId },
    select: { id: true, playerId: true, withdrawnAt: true, player: { select: { name: true } } },
  });
  if (!e) throw new MatchOpError(404, ErrorCode.NOT_FOUND, 'Esa inscripción no existe en este torneo.');
  return e;
}

export interface RetirementPreview {
  player: string;
  /** Partidas que pasarían a ganarlas el rival (o quedarían sin ganador). */
  affected: { matchId: number; label: string }[];
  /** Cambios de jugadores en partidas por jugar (p. ej. el siguiente del grupo ocupa su lugar). */
  replacements: { matchId: number; label: string; description: string }[];
}

/** Qué pasaría si el jugador se retira ahora (sin guardar nada). */
export async function previewRetirement(tx: Tx, tournamentId: number, enrollmentId: number): Promise<RetirementPreview> {
  const e = await enrollmentOrThrow(tx, tournamentId, enrollmentId);
  const row = await loadStateRow(tx, tournamentId);
  const input = toStateInput(row);
  const now = computeTournamentState(input);
  input.enrollments = input.enrollments.map((x) => (x.playerId === e.playerId ? { ...x, withdrawn: true, withdrawnAt: new Date() } : x));
  const after = computeTournamentState(input);
  const names = new Map(row.players.map((p) => [p.playerId, p.player.name]));
  const name = (id: number | null) => (id === null ? 'por definir' : (names.get(id) ?? `Jugador ${id}`));

  const affected: RetirementPreview['affected'] = [];
  const replacements: RetirementPreview['replacements'] = [];
  for (const ph of row.phases) {
    for (const m of ph.matches) {
      const label = `P${m.order} · ${m.roundName ?? ph.name}`;
      const before = now.matches.get(m.id);
      const next = after.matches.get(m.id);
      if (!before || !next) continue;
      if (next.auto && !before.auto) affected.push({ matchId: m.id, label });
      const changes = (['A', 'B'] as const)
        .map((side) => {
          const key = side === 'A' ? 'playerAId' : 'playerBId';
          return before[key] !== null && before[key] !== next[key] && next[key] !== null ? `entra ${name(next[key])} en lugar de ${name(before[key])}` : null;
        })
        .filter((x): x is string => x !== null);
      if (changes.length) replacements.push({ matchId: m.id, label, description: changes.join('; ') });
    }
  }
  return { player: e.player.name, affected, replacements };
}

export async function retirePlayer(
  tx: Tx,
  tournamentId: number,
  enrollmentId: number,
  reason: string,
  userId: number | null,
) {
  await lockTournamentFor(tx, tournamentId, 'retirePlayers');
  const e = await enrollmentOrThrow(tx, tournamentId, enrollmentId);
  if (e.withdrawnAt) {
    throw new MatchOpError(409, ErrorCode.ALREADY_WITHDRAWN, `${e.player.name} ya se retiró del torneo.`);
  }
  await tx.tournamentPlayer.update({
    where: { id: enrollmentId },
    data: { withdrawnAt: new Date(), withdrawReason: reason, withdrawnById: userId },
  });
  const sync = await syncOrThrow(tx, tournamentId);
  return { player: e.player.name, changedMatches: sync.changed };
}

// ─────────────────────────── Desempate manual ───────────────────────────

export interface TiebreakInput {
  phaseId: number;
  /** null = empate entre jugadores de distintos grupos (ranking de clasificados). */
  groupId: number | null;
  /** Orden final, del mejor al peor. */
  playerIds: number[];
  note: string;
}

/** Fija a mano el orden de un empate que ningún criterio separó (sorteo o partida extra). */
export async function resolveTie(tx: Tx, tournamentId: number, input: TiebreakInput, userId: number | null) {
  await lockTournamentFor(tx, tournamentId, 'enterResults');
  const row = await loadStateRow(tx, tournamentId);
  const phase = row.phases.find((p) => p.id === input.phaseId);
  if (!phase) throw new MatchOpError(404, ErrorCode.NOT_FOUND, 'Esa fase no pertenece a este torneo.');
  if (input.groupId !== null && !phase.groups.some((g) => g.id === input.groupId)) {
    throw new MatchOpError(404, ErrorCode.NOT_FOUND, 'Ese grupo no pertenece a esa fase.');
  }
  if (new Set(input.playerIds).size !== input.playerIds.length) {
    throw new MatchOpError(400, ErrorCode.VALIDATION_ERROR, 'Un jugador no puede aparecer dos veces en el orden.');
  }

  const state = computeTournamentState(toStateInput(row));
  const candidates =
    input.groupId !== null
      ? state.groups.get(input.groupId)?.complete
        ? state.groups.get(input.groupId)!.ties
        : []
      : state.qualification.get(input.phaseId)?.complete
        ? state.qualification.get(input.phaseId)!.ties
        : [];
  const key = playerSetKey(input.playerIds);
  if (!candidates.some((t) => playerSetKey(t.playerIds) === key)) {
    throw new MatchOpError(
      409,
      ErrorCode.TIE_NOT_FOUND,
      'Esos jugadores no están empatados después de todos los criterios (o el grupo/fase aún no termina).',
    );
  }

  await tx.standingTiebreak.create({
    data: { phaseId: input.phaseId, groupId: input.groupId, playerIds: input.playerIds, note: input.note, createdById: userId },
  });
  await syncOrThrow(tx, tournamentId);
}
