/**
 * Check-in del día del torneo (bloque C1): Presente / Ausente / sin confirmar, cerrar y reabrir el
 * check-in de un turno. Un AUSENTE no entra al sorteo; si ya estaba en un grupo, sus rivales ganan por
 * W.O. automático ("No se presentó"), que el sync calcula y deshace solo si vuelve a quedar presente.
 *
 * Cada cambio corre en una transacción, después de lockTournament(), deja un EnrollmentLog y sincroniza.
 * ADMIN y SUPER_ADMIN; política `checkIn` (PROGRAMADO y EN_CURSO).
 */
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { ErrorCode } from '../common/errors/error-codes.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { CheckInStatus } from './dto/check-in.dto.js';
import { shiftLabel } from './engine/shifts.js';
import { type TournamentStatus, checkAction } from './engine/tournament-policy.js';
import { computeTournamentState } from './engine/tournament-state.js';
import { conflictMessage, loadStateRow, lockTournament, syncTournament, toStateInput } from './tournament-sync.js';
import { MANUALLY_PLAYED } from './tournament-views.js';
import { TournamentsService } from './tournaments.service.js';

type Tx = Prisma.TransactionClient;

export const CHECK_IN_LABEL: Record<CheckInStatus, string> = {
  PRESENTE: 'Presente',
  AUSENTE: 'Ausente',
  PENDIENTE: 'Sin confirmar',
};

/** Una partida que cambia con el check-in. */
export interface CheckInMatchChange {
  matchId: number;
  /** "P12 · Grupo 3". */
  label: string;
  /** "Gana Ana Gómez por W.O." / "Vuelve a quedar pendiente". */
  description: string;
}

export interface CheckInPreview {
  /** Jugadores que cambian (uno al marcar; varios al cerrar el check-in). */
  players: { enrollmentId: number; name: string }[];
  /** Partidas que pasan a W.O. automático a favor del rival. */
  walkovers: CheckInMatchChange[];
  /** W.O. automáticos que se deshacen (vuelve a estar presente): la partida queda por jugar. */
  restored: CheckInMatchChange[];
}

@Injectable()
export class CheckInService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tournaments: TournamentsService,
  ) {}

  /** Qué partidas cambiarían si el inscrito pasa a `status` (sin guardar nada). */
  async preview(id: number, enrollmentId: number, status: CheckInStatus): Promise<CheckInPreview> {
    return this.prisma.$transaction(async (tx) => {
      await this.assertTournament(tx, id);
      const e = await this.enrollment(tx, id, enrollmentId);
      await this.assertCanChange(tx, id, e, status);
      return this.diff(tx, id, new Map([[e.playerId, status === 'AUSENTE']]), [{ enrollmentId: e.id, name: e.player.name }]);
    });
  }

  async set(id: number, enrollmentId: number, status: CheckInStatus, userId: number | null) {
    let changedMatches = 0;
    await this.prisma.$transaction(
      async (tx) => {
        await lockTournament(tx, id);
        await this.assertTournament(tx, id);
        const e = await this.enrollment(tx, id, enrollmentId);
        if (e.checkInStatus === status) return;
        await this.assertCanChange(tx, id, e, status);
        await tx.tournamentPlayer.update({
          where: { id: e.id },
          data: {
            checkInStatus: status,
            checkedInAt: status === 'PENDIENTE' ? null : new Date(),
            checkedInById: status === 'PENDIENTE' ? null : userId,
          },
        });
        await tx.enrollmentLog.create({
          data: {
            tournamentId: id,
            tournamentPlayerId: e.id,
            playerName: e.player.name,
            userId,
            action: 'CHECK_IN',
            before: { checkInStatus: e.checkInStatus },
            after: { checkInStatus: status },
          },
        });
        changedMatches = await this.syncOrThrow(tx, id);
      },
      { timeout: 30_000 },
    );
    return { ...(await this.tournaments.findAdmin(id)), changedMatches };
  }

  /** Cerrar el check-in: los "sin confirmar" del turno (o del torneo, sin turnos) quedan ausentes. */
  async closePreview(id: number, shiftId: number | undefined): Promise<CheckInPreview> {
    return this.prisma.$transaction(async (tx) => {
      await this.assertTournament(tx, id);
      const scope = await this.scope(tx, id, shiftId);
      const pending = await this.pendingToClose(tx, id, scope.shiftId);
      return this.diff(
        tx,
        id,
        new Map(pending.map((p) => [p.playerId, true])),
        pending.map((p) => ({ enrollmentId: p.id, name: p.player.name })),
      );
    });
  }

  async close(id: number, shiftId: number | undefined, userId: number | null) {
    let changedMatches = 0;
    await this.prisma.$transaction(
      async (tx) => {
        await lockTournament(tx, id);
        await this.assertTournament(tx, id);
        const scope = await this.scope(tx, id, shiftId);
        const pending = await this.pendingToClose(tx, id, scope.shiftId);
        const now = new Date();
        for (const p of pending) {
          await tx.tournamentPlayer.update({
            where: { id: p.id },
            data: { checkInStatus: 'AUSENTE', checkedInAt: now, checkedInById: userId },
          });
          await tx.enrollmentLog.create({
            data: {
              tournamentId: id,
              tournamentPlayerId: p.id,
              playerName: p.player.name,
              userId,
              action: 'CIERRE_CHECK_IN',
              before: { checkInStatus: 'PENDIENTE' },
              after: { checkInStatus: 'AUSENTE' },
              note: scope.label ? `Cierre del check-in del turno del ${scope.label}` : 'Cierre del check-in',
            },
          });
        }
        if (scope.shiftId) await tx.tournamentShift.update({ where: { id: scope.shiftId }, data: { checkInClosedAt: now } });
        changedMatches = await this.syncOrThrow(tx, id);
      },
      { timeout: 30_000 },
    );
    return { ...(await this.tournaments.findAdmin(id)), changedMatches };
  }

  /** Reabrir el check-in de un turno: los ausentes siguen ausentes (se cambian uno por uno). */
  async reopen(id: number, shiftId: number, userId: number | null) {
    await this.prisma.$transaction(async (tx) => {
      await lockTournament(tx, id);
      await this.assertTournament(tx, id);
      const scope = await this.scope(tx, id, shiftId);
      await tx.tournamentShift.update({ where: { id: shiftId }, data: { checkInClosedAt: null } });
      await tx.enrollmentLog.create({
        data: {
          tournamentId: id,
          userId,
          action: 'REAPERTURA_CHECK_IN',
          note: `Reapertura del check-in del turno del ${scope.label}`,
        },
      });
    });
    return this.tournaments.findAdmin(id);
  }

  // ─────────────── Ayudantes ───────────────

  private async assertTournament(tx: Tx, id: number) {
    const t = await tx.tournament.findUnique({ where: { id }, select: { status: true } });
    if (!t) throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: `No existe un torneo con id ${id}` });
    const violation = checkAction('checkIn', t.status as TournamentStatus);
    if (violation) throw new ConflictException({ code: violation.code, message: violation.message });
  }

  private async enrollment(tx: Tx, tournamentId: number, enrollmentId: number) {
    const e = await tx.tournamentPlayer.findFirst({
      where: { id: enrollmentId, tournamentId },
      select: { id: true, playerId: true, withdrawnAt: true, checkInStatus: true, player: { select: { name: true } } },
    });
    if (!e) throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Esa inscripción no existe en este torneo.' });
    return e;
  }

  /**
   * Un retirado no hace check-in. Marcar AUSENTE a quien ya jugó (o está jugando) una partida no tiene
   * sentido: para eso está "Retirar del torneo" (409 CHECK_IN_LOCKED).
   */
  private async assertCanChange(
    tx: Tx,
    tournamentId: number,
    e: { playerId: number; withdrawnAt: Date | null; player: { name: string } },
    status: CheckInStatus,
  ) {
    if (e.withdrawnAt) {
      throw new ConflictException({ code: ErrorCode.ALREADY_WITHDRAWN, message: `${e.player.name} se retiró del torneo: ya no hace check-in.` });
    }
    if (status === 'AUSENTE' && (await this.hasPlayed(tx, tournamentId, e.playerId))) {
      throw new ConflictException({
        code: ErrorCode.CHECK_IN_LOCKED,
        message: `${e.player.name} ya jugó (o está jugando) una partida: no se puede marcar ausente. Si se va del torneo, usa "Retirar del torneo".`,
      });
    }
  }

  /** Alguna partida EN_JUEGO o terminada a mano (los W.O. automáticos no cuentan). */
  private async hasPlayed(tx: Tx, tournamentId: number, playerId: number): Promise<boolean> {
    const n = await tx.match.count({
      where: {
        phase: { tournamentId },
        AND: [MANUALLY_PLAYED, { OR: [{ playerAId: playerId }, { playerBId: playerId }] }],
      },
    });
    return n > 0;
  }

  /** Con turnos, el cierre es de un turno (obligatorio); sin turnos, del torneo entero. */
  private async scope(tx: Tx, tournamentId: number, shiftId: number | undefined): Promise<{ shiftId: number | null; label: string | null }> {
    const shifts = await tx.tournamentShift.count({ where: { tournamentId } });
    if (!shifts) {
      if (shiftId) throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Este torneo no tiene turnos.' });
      return { shiftId: null, label: null };
    }
    if (!shiftId) throw new BadRequestException({ code: ErrorCode.SHIFT_REQUIRED, message: 'Este torneo tiene turnos: elige el turno.' });
    const shift = await tx.tournamentShift.findFirst({ where: { id: shiftId, tournamentId }, select: { startsAt: true } });
    if (!shift) throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Ese turno no existe en este torneo.' });
    return { shiftId, label: shiftLabel(shift.startsAt) };
  }

  /**
   * Los "sin confirmar" que el cierre marca ausentes. Quien ya jugó una partida obviamente llegó:
   * no se marca (queda sin confirmar; el admin lo marca presente).
   */
  private async pendingToClose(tx: Tx, tournamentId: number, shiftId: number | null) {
    const pending = await tx.tournamentPlayer.findMany({
      where: { tournamentId, withdrawnAt: null, checkInStatus: 'PENDIENTE', ...(shiftId ? { shiftId } : {}) },
      select: { id: true, playerId: true, player: { select: { name: true } } },
      orderBy: { player: { name: 'asc' } },
    });
    const result: typeof pending = [];
    for (const p of pending) if (!(await this.hasPlayed(tx, tournamentId, p.playerId))) result.push(p);
    return result;
  }

  /** Compara el estado actual con el que quedaría al cambiar las ausencias (`absent`: playerId → ausente). */
  private async diff(
    tx: Tx,
    tournamentId: number,
    absent: Map<number, boolean>,
    players: CheckInPreview['players'],
  ): Promise<CheckInPreview> {
    const row = await loadStateRow(tx, tournamentId);
    const input = toStateInput(row);
    const now = computeTournamentState(input);
    input.enrollments = input.enrollments.map((e) => (absent.has(e.playerId) ? { ...e, absent: absent.get(e.playerId)! } : e));
    const after = computeTournamentState(input);
    const names = new Map(row.players.map((p) => [p.playerId, p.player.name]));
    const groupNames = new Map(row.phases.flatMap((ph) => ph.groups.map((g) => [g.id, g.name] as const)));

    const walkovers: CheckInMatchChange[] = [];
    const restored: CheckInMatchChange[] = [];
    for (const ph of row.phases) {
      for (const m of ph.matches) {
        const before = now.matches.get(m.id);
        const next = after.matches.get(m.id);
        if (!before || !next) continue;
        const where = m.roundName && ph.type === 'ELIMINACION' ? m.roundName : (m.groupId !== null ? groupNames.get(m.groupId) : null) ?? ph.name;
        const label = `P${m.order ?? '?'} · ${where}`;
        if (next.auto && !before.auto) {
          const winner = next.auto.winnerSide === 'A' ? next.playerAId : next.auto.winnerSide === 'B' ? next.playerBId : null;
          walkovers.push({
            matchId: m.id,
            label,
            description: winner !== null ? `Gana ${names.get(winner) ?? 'el rival'} por W.O.` : 'Ninguno de los dos se presentó',
          });
        } else if (before.auto && !next.auto) {
          restored.push({ matchId: m.id, label, description: 'Vuelve a quedar por jugar' });
        }
      }
    }
    return { players, walkovers, restored };
  }

  private async syncOrThrow(tx: Tx, tournamentId: number): Promise<number> {
    const { conflicts, changed } = await syncTournament(tx, tournamentId);
    if (conflicts.length) {
      const { message, details } = conflictMessage(conflicts);
      throw new ConflictException({ code: ErrorCode.RESULT_LOCKED, message, details });
    }
    return changed;
  }
}
