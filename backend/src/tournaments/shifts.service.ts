/**
 * Turnos de la fase de grupos (parte 4 del plan): "Horarios de grupos" (SUPER_ADMIN) y el sorteo de
 * los grupos de cada turno (ADMIN+), con numeración global de grupos y una mesa por grupo.
 * Todo corre en una transacción, después de lockTournament(), con consultas de a una.
 */
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { ErrorCode } from '../common/errors/error-codes.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { type EnrolledEntrant, ShiftDrawError, buildShiftGroups } from './engine/build-fixture.js';
import type { TournamentConfig } from './engine/config.types.js';
import { type Rng, secureRng, seededRng } from './engine/random.js';
import {
  assignTables,
  planGroupNumbers,
  shiftFormatProblem,
  shiftLabel,
  shiftTables,
} from './engine/shifts.js';
import { type TournamentAction, type TournamentStatus, checkAction } from './engine/tournament-policy.js';
import type { CreateShiftDto, DrawShiftDto, ShiftTablesDto, UpdateShiftDto } from './dto/shift.dto.js';
import { createGroup, createMatches, deleteFixture } from './fixture-writer.js';
import { conflictMessage, lockTournament, syncTournament } from './tournament-sync.js';
import { TournamentsService } from './tournaments.service.js';

type Tx = Prisma.TransactionClient;

/** Sede del torneo (Tournament.venues). */
interface VenueRow {
  id: string;
  name: string;
  tableCount: number;
  tables?: number[] | null;
}

/** Mesas guardadas en TournamentShift.tables. */
export type ShiftTablesJson = { venueId: string; tables: number[] }[];

/** Grupo de la fase de grupos, con lo necesario para numerar. */
interface GroupRow {
  id: number;
  shiftId: number | null;
  number: number | null;
}

@Injectable()
export class ShiftsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tournaments: TournamentsService,
  ) {}

  // ─────────────── Horarios de grupos (SUPER_ADMIN) ───────────────

  async create(id: number, dto: CreateShiftDto) {
    let fixtureDiscarded = false;
    await this.prisma.$transaction(async (tx) => {
      const t = await this.lockAndLoad(tx, id, 'manageShifts');
      const tables = this.validTables(t.venues, dto.tables);
      const existing = await tx.tournamentShift.count({ where: { tournamentId: id } });
      if (existing === 0 && t.fixtureGeneratedAt) {
        // El fixture actual se sorteó sin turnos (grupos con letra): con turnos no sirve
        const groups = await tx.group.count({ where: { phase: { tournamentId: id } } });
        const matches = await tx.match.count({ where: { phase: { tournamentId: id } } });
        if (groups + matches > 0) {
          if (t.status !== 'BORRADOR') {
            throw new ConflictException({
              code: ErrorCode.INVALID_STATE,
              message: 'Este torneo ya tiene su fixture sin turnos. Para usar turnos, vuelve a borrador y crea el turno.',
            });
          }
          await deleteFixture(tx, id);
          fixtureDiscarded = true;
        }
      }
      const shift = await tx.tournamentShift.create({
        data: { tournamentId: id, startsAt: new Date(dto.startsAt), tables: tables as unknown as Prisma.InputJsonValue },
        select: { id: true },
      });
      // El primer turno recibe a los que ya estaban inscritos
      if (existing === 0) {
        await tx.tournamentPlayer.updateMany({ where: { tournamentId: id, shiftId: null }, data: { shiftId: shift.id } });
      }
      await this.renumber(tx, id);
    });
    return { ...(await this.tournaments.findAdmin(id)), fixtureDiscarded };
  }

  /**
   * Cambiar el día/hora puede cambiar el orden de los turnos y con él los números de los grupos: si
   * los de un turno ya empezado cambiarían, se rechaza (409 GROUP_NUMBERS_LOCKED) y no cambia nada.
   */
  async update(id: number, shiftId: number, dto: UpdateShiftDto) {
    await this.prisma.$transaction(async (tx) => {
      const t = await this.lockAndLoad(tx, id, 'manageShifts');
      const shift = await this.getShift(tx, id, shiftId);
      const data: Prisma.TournamentShiftUpdateInput = {};
      if (dto.tables !== undefined) data.tables = this.validTables(t.venues, dto.tables) as unknown as Prisma.InputJsonValue;
      const startsAt = dto.startsAt !== undefined ? new Date(dto.startsAt) : null;
      if (startsAt && startsAt.getTime() !== shift.startsAt.getTime()) {
        data.startsAt = startsAt;
        await this.renumber(tx, id, { startsAt: { shiftId, value: startsAt }, action: 'cambiar la hora del turno' });
        // Las partidas pendientes del turno toman la hora nueva (si tenían la del turno)
        await tx.match.updateMany({
          where: { group: { shiftId }, status: 'PENDIENTE', scheduledAt: shift.startsAt },
          data: { scheduledAt: startsAt },
        });
      }
      await tx.tournamentShift.update({ where: { id: shiftId }, data });
      if (data.startsAt) await this.renumberMatches(tx, id);
    });
    return this.tournaments.findAdmin(id);
  }

  async remove(id: number, shiftId: number) {
    await this.prisma.$transaction(async (tx) => {
      await this.lockAndLoad(tx, id, 'manageShifts');
      await this.getShift(tx, id, shiftId);
      const players = await tx.tournamentPlayer.count({ where: { shiftId } });
      if (players > 0) {
        throw new ConflictException({
          code: ErrorCode.SHIFT_HAS_PLAYERS,
          message: `Este turno tiene ${players} ${players === 1 ? 'inscrito' : 'inscritos'}: muévelos a otro turno antes de eliminarlo.`,
        });
      }
      await tx.tournamentShift.delete({ where: { id: shiftId } });
      await this.renumber(tx, id);
    });
    return this.tournaments.findAdmin(id);
  }

  // ─────────────── Sorteo del turno (ADMIN+) ───────────────

  /**
   * Sortea (o vuelve a sortear) los grupos de un turno con sus inscritos activos: Grupo N con la
   * numeración global, una mesa por grupo (repartidas si no alcanzan) y la hora del turno en sus
   * partidas. Se puede mientras ninguna partida del turno haya empezado.
   */
  async draw(id: number, shiftId: number, dto: DrawShiftDto, rng: Rng = secureRng) {
    let tableWarning: string | null = null;
    await this.prisma.$transaction(
      async (tx) => {
        const t = await this.lockAndLoad(tx, id, 'drawShift');
        const config = t.config as unknown as TournamentConfig;
        const shift = await this.getShift(tx, id, shiftId);
        const phase = await tx.phase.findFirst({ where: { tournamentId: id, order: 1, type: 'GRUPOS' } });
        if (!t.fixtureGeneratedAt || !phase) {
          throw new ConflictException({
            code: ErrorCode.FIXTURE_REQUIRED,
            message: 'Primero genera el fixture del torneo (crea las fases donde van los grupos).',
          });
        }
        const groups = await this.phaseGroups(tx, phase.id);
        const started = await this.startedShifts(tx, phase.id, groups);
        const label = shiftLabel(shift.startsAt);
        if (started.has(shiftId)) {
          throw new ConflictException({
            code: ErrorCode.SHIFT_STARTED,
            message: `El turno del ${label} ya empezó (tiene partidas en juego o jugadas): no se puede volver a sortear.`,
          });
        }

        const enrollments = await tx.tournamentPlayer.findMany({
          where: { tournamentId: id, shiftId, withdrawnAt: null },
          select: { id: true, playerId: true, seed: true, player: { select: { name: true } } },
        });
        const entrants: EnrolledEntrant[] = enrollments.map((e) => ({
          tournamentPlayerId: e.id,
          playerId: e.playerId,
          name: e.player.name,
          seed: e.seed,
        }));
        const current = groups.filter((g) => g.shiftId === shiftId);
        const keep = dto.keepGroupCount && current.length ? current.length : undefined;

        // Cuántos grupos salen (para numerar antes de sortear de verdad)
        const groupCount = this.buildGroups(config, entrants, 1, keep, seededRng(1)).groups.length;
        const shifts = await this.shiftsOf(tx, id);
        const numbering = this.numbering(shifts, groups, started, { shiftId, groupCount });
        this.assertNotLocked(numbering.locked, shifts, `sortear con ${groupCount} grupos`, current.length);
        const firstNumber = numbering.firstNumbers.get(shiftId)!;
        const plan = this.buildGroups(config, entrants, firstNumber, keep, rng);

        // Borrar los grupos anteriores del turno (en cascada: partidas, slots y miembros)
        await tx.group.deleteMany({ where: { shiftId } });
        await this.applyNumbers(tx, groups.filter((g) => g.shiftId !== shiftId), numbering.firstNumbers);

        const venues = (Array.isArray(t.venues) ? t.venues : []) as unknown as VenueRow[];
        const assignment = assignTables(plan.groups.length, shiftTables(shift.tables as unknown as ShiftTablesJson, venues));
        tableWarning = assignment.warning;
        const groupIds = new Map<string, number>();
        for (const [i, g] of plan.groups.entries()) {
          const table = assignment.tables[i];
          groupIds.set(
            `0:${g.key}`,
            await createGroup(tx, phase.id, g, {
              shiftId,
              number: firstNumber + i,
              venueName: table?.venueName ?? null,
              tableNumber: table?.tableNumber ?? null,
            }),
          );
        }
        await createMatches(tx, phase.id, 0, plan.matches, { phaseIds: new Map([[0, phase.id]]), groupIds, matchIds: new Map() });
        // Las partidas toman la hora del turno y la mesa de su grupo
        for (const [i, g] of plan.groups.entries()) {
          const table = assignment.tables[i];
          await tx.match.updateMany({
            where: { groupId: groupIds.get(`0:${g.key}`) },
            data: { scheduledAt: shift.startsAt, venueName: table?.venueName ?? null, tableNumber: table?.tableNumber ?? null },
          });
        }
        await this.renumberMatches(tx, id);
        await tx.tournamentShift.update({ where: { id: shiftId }, data: { groupsDrawnAt: new Date() } });

        const { conflicts } = await syncTournament(tx, id);
        if (conflicts.length) {
          const { message, details } = conflictMessage(conflicts);
          throw new ConflictException({ code: ErrorCode.RESULT_LOCKED, message, details });
        }
      },
      { timeout: 30_000 },
    );
    return { ...(await this.tournaments.findAdmin(id)), tableWarning };
  }

  // ─────────────── Ayudantes ───────────────

  private buildGroups(config: TournamentConfig, entrants: EnrolledEntrant[], firstNumber: number, keep: number | undefined, rng: Rng) {
    try {
      return buildShiftGroups(config, 0, { firstNumber, entrants, groupCount: keep }, rng);
    } catch (error) {
      if (error instanceof ShiftDrawError) {
        throw new BadRequestException({ code: ErrorCode.INVALID_GROUPS, message: error.message });
      }
      throw error;
    }
  }

  private async lockAndLoad(tx: Tx, id: number, action: TournamentAction) {
    await lockTournament(tx, id);
    const t = await tx.tournament.findUnique({
      where: { id },
      select: { status: true, config: true, venues: true, fixtureGeneratedAt: true },
    });
    if (!t) throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: `No existe un torneo con id ${id}` });
    const violation = checkAction(action, t.status as TournamentStatus);
    if (violation) throw new ConflictException({ code: violation.code, message: violation.message });
    const problem = shiftFormatProblem(t.config as unknown as TournamentConfig);
    if (problem) throw new BadRequestException({ code: ErrorCode.INVALID_CONFIG, message: problem });
    return t;
  }

  private async getShift(tx: Tx, tournamentId: number, shiftId: number) {
    const shift = await tx.tournamentShift.findFirst({ where: { id: shiftId, tournamentId } });
    if (!shift) throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Ese turno no existe en este torneo.' });
    return shift;
  }

  private shiftsOf(tx: Tx, tournamentId: number) {
    return tx.tournamentShift.findMany({ where: { tournamentId }, select: { id: true, startsAt: true } });
  }

  private phaseGroups(tx: Tx, phaseId: number): Promise<GroupRow[]> {
    return tx.group.findMany({ where: { phaseId }, select: { id: true, shiftId: true, number: true } });
  }

  /** Turnos empezados: con alguna partida EN_JUEGO o terminada a mano (como el inicio de una fase). */
  private async startedShifts(tx: Tx, phaseId: number, groups: GroupRow[]): Promise<Set<number>> {
    const played = await tx.match.findMany({
      where: { phaseId, OR: [{ status: 'EN_JUEGO' }, { status: 'FINALIZADA', isAutomatic: false }] },
      select: { groupId: true },
    });
    const shiftOfGroup = new Map(groups.map((g) => [g.id, g.shiftId]));
    return new Set(played.map((m) => shiftOfGroup.get(m.groupId ?? -1)).filter((s): s is number => s !== null && s !== undefined));
  }

  /** Numeración nueva con un turno re-sorteado (`drawn`) o con otra hora (`startsAt`). */
  private numbering(
    shifts: { id: number; startsAt: Date }[],
    groups: GroupRow[],
    started: Set<number>,
    change: { shiftId?: number; groupCount?: number; startsAt?: Date } = {},
  ) {
    return planGroupNumbers(
      shifts.map((s) => {
        const own = groups.filter((g) => g.shiftId === s.id && g.number !== null);
        return {
          id: s.id,
          startsAt: change.startsAt && change.shiftId === s.id ? change.startsAt : s.startsAt,
          groupCount: change.groupCount !== undefined && change.shiftId === s.id ? change.groupCount : own.length,
          started: started.has(s.id),
          currentFirst: own.length ? Math.min(...own.map((g) => g.number!)) : null,
        };
      }),
    );
  }

  private assertNotLocked(locked: number[], shifts: { id: number; startsAt: Date }[], action: string, keepCount?: number) {
    if (!locked.length) return;
    const names = locked.map((sid) => `el del ${shiftLabel(shifts.find((s) => s.id === sid)!.startsAt)}`).join(', ');
    const hint = keepCount ? ` Sortea manteniendo la cantidad de grupos (${keepCount}): así no cambia ningún número.` : '';
    throw new ConflictException({
      code: ErrorCode.GROUP_NUMBERS_LOCKED,
      message: `No se puede ${action}: cambiarían los números de los grupos de un turno que ya empezó (${names}).${hint}`,
    });
  }

  /**
   * Recalcula la numeración global (al crear/eliminar un turno o cambiarle la hora) y la aplica.
   * Si un turno empezado cambiaría de números: 409 GROUP_NUMBERS_LOCKED.
   */
  private async renumber(tx: Tx, tournamentId: number, opts: { startsAt?: { shiftId: number; value: Date }; action?: string } = {}) {
    const phase = await tx.phase.findFirst({ where: { tournamentId, order: 1, type: 'GRUPOS' }, select: { id: true } });
    if (!phase) return;
    const groups = await this.phaseGroups(tx, phase.id);
    if (!groups.some((g) => g.shiftId !== null)) return;
    const shifts = await this.shiftsOf(tx, tournamentId);
    const started = await this.startedShifts(tx, phase.id, groups);
    const numbering = this.numbering(shifts, groups, started, opts.startsAt ? { shiftId: opts.startsAt.shiftId, startsAt: opts.startsAt.value } : {});
    this.assertNotLocked(numbering.locked, shifts, opts.action ?? 'cambiar los turnos');
    await this.applyNumbers(tx, groups, numbering.firstNumbers);
  }

  /**
   * Aplica los números nuevos conservando el orden dentro de cada turno. En dos pasos (primero
   * nombres temporales) para no chocar con el índice único [phaseId, name].
   */
  private async applyNumbers(tx: Tx, groups: GroupRow[], firstNumbers: Map<number, number>) {
    const changes: { id: number; number: number }[] = [];
    for (const [shiftId, first] of firstNumbers) {
      const own = groups.filter((g) => g.shiftId === shiftId && g.number !== null).sort((a, b) => a.number! - b.number!);
      own.forEach((g, i) => {
        if (g.number !== first + i) changes.push({ id: g.id, number: first + i });
      });
    }
    for (const c of changes) await tx.group.update({ where: { id: c.id }, data: { name: `~${c.id}`, number: -c.id } });
    for (const c of changes) await tx.group.update({ where: { id: c.id }, data: { name: `Grupo ${c.number}`, number: c.number } });
  }

  /** P1, P2… de la fase de grupos (la primera fase): por turno (hora), jornada y número de grupo. */
  private async renumberMatches(tx: Tx, tournamentId: number) {
    await tx.$executeRaw`
      UPDATE matches m SET "order" = r.rn
      FROM (
        SELECT m2.id, ROW_NUMBER() OVER (
          ORDER BY s."startsAt" NULLS LAST, s.id, m2.round, g.number, m2."order", m2.id
        ) AS rn
        FROM matches m2
        JOIN phases p ON p.id = m2."phaseId"
        JOIN groups g ON g.id = m2."groupId"
        LEFT JOIN tournament_shifts s ON s.id = g."shiftId"
        WHERE p."tournamentId" = ${tournamentId} AND p."order" = 1
      ) r
      WHERE m.id = r.id`;
  }

  /** Las mesas deben existir en las sedes del torneo (sin sedes, el turno va sin mesas). */
  private validTables(venuesJson: Prisma.JsonValue, tables: ShiftTablesDto[]): ShiftTablesJson {
    const venues = (Array.isArray(venuesJson) ? venuesJson : []) as unknown as VenueRow[];
    const bad = (message: string) => new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message });
    const result: ShiftTablesJson = [];
    for (const t of tables) {
      const venue = venues.find((v) => v.id === t.venueId);
      if (!venue) throw bad(venues.length ? 'Una de las sedes del turno no es una sede del torneo.' : 'Primero configura las sedes del torneo con sus mesas.');
      if (result.some((r) => r.venueId === t.venueId)) throw bad(`La sede ${venue.name} está repetida en el turno.`);
      const available = venue.tables?.length ? venue.tables : Array.from({ length: venue.tableCount }, (_, i) => i + 1);
      const missing = t.tables.find((n) => !available.includes(n));
      if (missing !== undefined) throw bad(`${venue.name} no tiene la mesa ${missing}.`);
      const unique = [...new Set(t.tables)].sort((a, b) => a - b);
      if (unique.length) result.push({ venueId: t.venueId, tables: unique });
    }
    return result;
  }
}
