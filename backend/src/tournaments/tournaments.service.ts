import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { AuthUser } from '../auth/auth.types.js';
import { ErrorCode } from '../common/errors/error-codes.js';
import { Prisma, MatchStatus } from '../generated/prisma/client.js';
import { PUBLIC_PLAYER_SELECT } from '../players/players.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ImageService } from '../storage/image.service.js';
import { StorageService } from '../storage/storage.service.js';
import {
  type EnrolledEntrant,
  FixtureConfigError,
  type GroupPlan,
  buildFixture,
  buildKnockoutPlan,
  buildPhaseShells,
  groupMatches,
  groupSizeProblem,
} from './engine/build-fixture.js';
import { AUTO_ENTRANTS, type TournamentConfig } from './engine/config.types.js';
import {
  type CategoryDistances,
  DEFAULT_CATEGORY_DISTANCES,
  PLAYER_CATEGORIES,
  type PlayerCategory,
  readCategoryDistances,
} from './engine/categories.js';
import { type ConfigIssue, validateConfigForEditing, validateTournamentConfig } from './engine/config-validator.js';
import { shiftFormatProblem, shiftLabel } from './engine/shifts.js';
import type { Rng } from './engine/random.js';
import { TOURNAMENT_TEMPLATES } from './engine/templates.js';
import {
  type PolicyViolation,
  type TournamentAction,
  type TournamentStatus,
  checkAction,
  checkTransition,
} from './engine/tournament-policy.js';
import type {
  AdminTournamentsQueryDto,
  CategoryDistancesDto,
  CreateTournamentDto,
  EnrollPlayerDto,
  MovePlayerDto,
  SwapPlayersDto,
  TournamentsQueryDto,
  UpdateEnrollmentDto,
  UpdateTournamentDto,
  ValidateConfigDto,
} from './dto/tournament.dto.js';
import {
  createMatches,
  deleteFixture,
  renumberGroupPhaseMatches,
  replacePhaseMatches,
  startedShifts,
  writeFixture,
} from './fixture-writer.js';
import { conflictMessage, lockTournament, syncTournament } from './tournament-sync.js';
import {
  type AutoBracketPhase,
  GROUP_ORDER,
  TOURNAMENT_DETAIL_INCLUDE,
  allowedActions,
  shiftStatus,
  autoBracketInfo,
  dateOnly,
  formatSummary,
  MANUALLY_PLAYED,
  outPlayerIds,
  toPublicPlayer,
  toTournamentDetail,
} from './tournament-views.js';

const PUBLIC_STATUSES: TournamentStatus[] = ['PROGRAMADO', 'EN_CURSO', 'FINALIZADO'];

const toDate = (value: string) => new Date(`${value.slice(0, 10)}T00:00:00.000Z`);

@Injectable()
export class TournamentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly image: ImageService,
  ) {}

  // ─────────────── Formato ───────────────

  templates() {
    return TOURNAMENT_TEMPLATES;
  }

  /** Lo usa el editor de formato (asistente y gestión): lo que depende de los jugadores es advertencia. */
  validateConfig({ config, playerCount }: ValidateConfigDto) {
    return validateConfigForEditing(config as TournamentConfig, playerCount ?? null);
  }

  // ─────────────── Público ───────────────

  async listPublic(query: TournamentsQueryDto) {
    return this.list(
      { status: query.status ? query.status : { in: PUBLIC_STATUSES } },
      query,
      // Próximos: el más cercano primero; en curso y finalizados: el más reciente primero
      query.status === 'PROGRAMADO' ? 'asc' : 'desc',
    );
  }

  async findPublic(id: number) {
    const t = await this.prisma.tournament.findUnique({ where: { id }, include: TOURNAMENT_DETAIL_INCLUDE });
    if (!t || t.status === 'BORRADOR') throw this.notFound(id);
    return toTournamentDetail(this.storage, t);
  }

  // ─────────────── Panel ───────────────

  listAdmin(query: AdminTournamentsQueryDto) {
    return this.list(query.status ? { status: query.status } : {}, query, 'desc');
  }

  async findAdmin(id: number) {
    const t = await this.prisma.tournament.findUnique({ where: { id }, include: TOURNAMENT_DETAIL_INCLUDE });
    if (!t) throw this.notFound(id);
    const [enrollments, counts, playedIds] = await Promise.all([
      this.prisma.tournamentPlayer.findMany({
        where: { tournamentId: id },
        select: {
          id: true, seed: true, targetPoints: true, category: true, createdAt: true, withdrawnAt: true, withdrawReason: true,
          shiftId: true, checkInStatus: true, checkedInAt: true, player: { select: PUBLIC_PLAYER_SELECT },
        },
      }),
      this.matchCounts(id),
      this.playersWhoPlayed(this.prisma, id),
    ]);
    const autoBracket = autoBracketInfo(
      t.config as unknown as TournamentConfig,
      t.phases.map((ph) => ({
        ...ph,
        groups: ph.groups.map((g) => ({ playerIds: g.players.map((gp) => gp.tournamentPlayer.player.id) })),
      })),
      outPlayerIds(t.players),
    );
    const shifts = shiftStatus(t.shifts, t.players);
    const handicap = (t.config as unknown as TournamentConfig).rules.handicap;
    const ctx = { hasFixture: t.fixtureGeneratedAt !== null, ...counts, autoBracket, shifts, handicap };
    return {
      ...toTournamentDetail(this.storage, t, { includePrivate: true }),
      fixtureGeneratedAt: t.fixtureGeneratedAt,
      matchCounts: counts,
      autoBracket,
      shiftStatus: shifts,
      allowedActions: allowedActions(t.status, ctx),
      enrollments: enrollments
        .map((e) => ({
          id: e.id,
          seed: e.seed,
          targetPoints: e.targetPoints,
          category: e.category,
          /** Ya jugó (o está jugando) alguna partida en el torneo: su categoría queda fija. */
          hasPlayed: playedIds.has(e.player.id),
          createdAt: e.createdAt,
          withdrawnAt: e.withdrawnAt,
          withdrawReason: e.withdrawReason,
          shiftId: e.shiftId,
          checkInStatus: e.checkInStatus,
          checkedInAt: e.checkedInAt,
          player: toPublicPlayer(this.storage, e.player),
        }))
        .sort((a, b) => (a.seed ?? 999) - (b.seed ?? 999) || a.player.name.localeCompare(b.player.name, 'es')),
    };
  }

  async create(dto: CreateTournamentDto, user: AuthUser) {
    const config = dto.config as TournamentConfig;
    this.assertConfig(config);
    if (dto.categoryDistances && !config.rules.handicap) throw this.handicapDisabled();
    this.assertDates(dto.startDate, dto.endDate ?? null);
    this.assertVenues(dto.venues);
    const venue = dto.venue ?? (dto.venues && dto.venues.length ? dto.venues.map((v) => v.name).join(', ') : null);
    const t = await this.prisma.tournament.create({
      data: {
        name: dto.name,
        description: dto.description ?? null,
        venue,
        venues: (dto.venues ?? undefined) as unknown as Prisma.InputJsonValue | undefined,
        startDate: toDate(dto.startDate),
        endDate: dto.endDate ? toDate(dto.endDate) : null,
        config: config as unknown as Prisma.InputJsonValue,
        categoryDistances: config.rules.handicap
          ? (this.distancesFrom(dto.categoryDistances) as unknown as Prisma.InputJsonValue)
          : Prisma.DbNull,
        createdById: user.id,
      },
      select: { id: true },
    });
    return this.findAdmin(t.id);
  }

  async update(id: number, dto: UpdateTournamentDto) {
    const t = await this.getOrThrow(id);
    const infoChanged = ['name', 'description', 'venue', 'venues', 'startDate', 'endDate'].some(
      (k) => dto[k as keyof UpdateTournamentDto] !== undefined,
    );
    if (infoChanged) this.assertPolicy('editInfo', t.status);
    if (dto.config) {
      this.assertPolicy('editConfig', t.status);
      this.assertConfig(dto.config as TournamentConfig);
      if (await this.hasShifts(id)) this.assertShiftFormat(dto.config as TournamentConfig);
    }
    const startDate = dto.startDate ?? dateOnly(t.startDate)!;
    const endDate = dto.endDate !== undefined ? dto.endDate : dateOnly(t.endDate);
    this.assertDates(startDate, endDate);
    this.assertVenues(dto.venues);

    let venue = dto.venue;
    if (venue === undefined && dto.venues !== undefined) {
      venue = dto.venues && dto.venues.length ? dto.venues.map((v) => v.name).join(', ') : null;
    }

    const fixtureDiscarded = !!dto.config && t.fixtureGeneratedAt !== null;
    await this.prisma.$transaction(async (tx) => {
      await tx.tournament.update({
        where: { id },
        data: {
          name: dto.name,
          description: dto.description,
          venue: venue !== undefined ? venue : undefined,
          venues: dto.venues !== undefined ? ((dto.venues ?? Prisma.JsonNull) as unknown as Prisma.InputJsonValue) : undefined,
          startDate: dto.startDate ? toDate(dto.startDate) : undefined,
          endDate: dto.endDate === undefined ? undefined : dto.endDate ? toDate(dto.endDate) : null,
          config: dto.config ? (dto.config as unknown as Prisma.InputJsonValue) : undefined,
        },
      });
      // Cambiar el formato invalida el fixture generado
      if (fixtureDiscarded) await deleteFixture(tx, id);
      if (dto.config) {
        const before = (t.config as unknown as TournamentConfig).rules.handicap;
        const after = (dto.config as TournamentConfig).rules.handicap;
        if (before !== after) await this.toggleHandicap(tx, id, after, t.categoryDistances);
      }
    });
    return { ...(await this.findAdmin(id)), fixtureDiscarded };
  }

  async remove(id: number) {
    const t = await this.getOrThrow(id);
    this.assertPolicy('delete', t.status);

    const filesToDelete = await this.prisma.$transaction(async (tx) => {
      await lockTournament(tx, id);
      const current = await tx.tournament.findUnique({
        where: { id },
        select: { coverPhotoKey: true },
      });
      if (!current) throw this.notFound(id);

      const sheetMatches = await tx.match.findMany({
        where: { phase: { tournamentId: id }, sheetPhotoKey: { not: null } },
        select: { sheetPhotoKey: true },
      });

      // Borramos fases e inscripciones antes que el torneo para evitar restricciones FK entre
      // tournament_players.shiftId (Restrict) y tournament_shifts (Cascade).
      await tx.phase.deleteMany({ where: { tournamentId: id } });
      await tx.tournamentPlayer.deleteMany({ where: { tournamentId: id } });
      await tx.tournament.delete({ where: { id } });

      const keys: string[] = [];
      if (current.coverPhotoKey) keys.push(current.coverPhotoKey);
      for (const m of sheetMatches) {
        if (m.sheetPhotoKey) keys.push(m.sheetPhotoKey);
      }
      return keys;
    });

    // Los archivos se borran solo después de que la base confirmó el borrado
    for (const key of filesToDelete) {
      await this.storage.delete(key).catch(() => {});
    }
  }

  async uploadCover(id: number, file: Express.Multer.File) {
    const t = await this.prisma.tournament.findUnique({
      where: { id },
      select: { id: true, coverPhotoKey: true },
    });
    if (!t) throw this.notFound(id);

    const processed = await this.image.processCover(file.buffer);
    const newKey = await this.storage.save(processed.data, {
      folder: 'tournaments',
      extension: processed.extension,
      contentType: processed.contentType,
    });

    const oldKey = t.coverPhotoKey;
    try {
      await this.prisma.tournament.update({
        where: { id },
        data: { coverPhotoKey: newKey },
      });
    } catch (err) {
      await this.storage.delete(newKey);
      throw err;
    }

    if (oldKey) {
      await this.storage.delete(oldKey).catch(() => {});
    }

    return { coverPhotoUrl: this.storage.publicUrl(newKey) };
  }

  async deleteCover(id: number) {
    const t = await this.prisma.tournament.findUnique({
      where: { id },
      select: { id: true, coverPhotoKey: true },
    });
    if (!t) throw this.notFound(id);
    if (!t.coverPhotoKey) return { ok: true };

    const oldKey = t.coverPhotoKey;
    await this.prisma.tournament.update({
      where: { id },
      data: { coverPhotoKey: null },
    });
    await this.storage.delete(oldKey).catch(() => {});
    return { ok: true };
  }

  // ─────────────── Fixture ───────────────

  async generateFixture(id: number, rng?: Rng) {
    const t = await this.getOrThrow(id);
    this.assertPolicy('generateFixture', t.status, (await this.matchCounts(id)).playedMatches);

    // Con turnos: solo las fases ("Iniciar"); los grupos salen del sorteo de cada turno
    if (await this.hasShifts(id)) {
      const config = t.config as unknown as TournamentConfig;
      this.assertShiftFormat(config);
      await this.prisma.$transaction((tx) => writeFixture(tx, id, buildPhaseShells(config)));
      return this.findAdmin(id);
    }

    const enrollments = await this.prisma.tournamentPlayer.findMany({
      where: { tournamentId: id },
      select: { id: true, playerId: true, seed: true, player: { select: { name: true } } },
    });
    const entrants: EnrolledEntrant[] = enrollments.map((e) => ({
      tournamentPlayerId: e.id,
      playerId: e.playerId,
      name: e.player.name,
      seed: e.seed,
    }));
    if (entrants.length < 2) {
      throw new BadRequestException({
        code: ErrorCode.INVALID_CONFIG,
        message: `Se necesitan al menos 2 jugadores inscritos (hay ${entrants.length}).`,
      });
    }

    let plan;
    try {
      plan = buildFixture(t.config as unknown as TournamentConfig, entrants, rng);
    } catch (error) {
      if (error instanceof FixtureConfigError) throw this.invalidConfig(error.issues, entrants.length);
      throw error;
    }
    await this.prisma.$transaction((tx) => writeFixture(tx, id, plan), { timeout: 30_000 });
    return this.findAdmin(id);
  }

  /**
   * "Generar cuadro" (ADMIN+): rehace SOLO la eliminación con "los que clasifiquen" con el número
   * real de clasificados (p. ej. después de retiros en los grupos). Se puede mientras no haya ninguna
   * partida de eliminación en juego o jugada; se pierde la programación (fecha/mesa) de esas partidas.
   */
  async generateBracket(id: number) {
    await this.prisma.$transaction(
      async (tx) => {
        await lockTournament(tx, id);
        const t = await tx.tournament.findUnique({
          where: { id },
          select: { status: true, config: true, fixtureGeneratedAt: true },
        });
        if (!t) throw this.notFound(id);
        const config = t.config as unknown as TournamentConfig;
        if (!t.fixtureGeneratedAt) {
          throw new ConflictException({ code: ErrorCode.FIXTURE_REQUIRED, message: 'Primero genera el fixture del torneo.' });
        }

        // Consultas planas y de a una (estamos dentro de una transacción)
        const phases = await tx.phase.findMany({ where: { tournamentId: id }, orderBy: { order: 'asc' } });
        const groups = await tx.group.findMany({
          where: { phase: { tournamentId: id } },
          include: { players: { select: { tournamentPlayer: { select: { playerId: true } } } } },
        });
        const matches = await tx.match.findMany({
          where: { phase: { tournamentId: id } },
          select: { phaseId: true, status: true, isAutomatic: true },
        });
        const out = await tx.tournamentPlayer.findMany({
          where: { tournamentId: id, OR: [{ withdrawnAt: { not: null } }, { checkInStatus: 'AUSENTE' }] },
          select: { playerId: true },
        });
        const shaped: AutoBracketPhase[] = phases.map((ph) => ({
          ...ph,
          groups: groups
            .filter((g) => g.phaseId === ph.id)
            .map((g) => ({ playerIds: g.players.map((gp) => gp.tournamentPlayer.playerId) })),
          matches: matches.filter((m) => m.phaseId === ph.id),
        }));
        const info = autoBracketInfo(config, shaped, new Set(out.map((w) => w.playerId)));
        if (!info) {
          throw new BadRequestException({
            code: ErrorCode.INVALID_CONFIG,
            message: 'Este torneo no tiene una eliminación con "los que clasifiquen": su cuadro se arma con el fixture.',
          });
        }
        this.assertPolicy('generateBracket', t.status, info.playedMatches);
        await this.assertShiftsDrawn(tx, id);

        let plan;
        try {
          plan = buildKnockoutPlan(config, info.phaseIndex, info.qualifiers);
        } catch (error) {
          if (error instanceof FixtureConfigError) throw this.invalidConfig(error.issues);
          throw error;
        }
        await replacePhaseMatches(tx, info.phaseId, plan, new Map(phases.map((ph) => [ph.order - 1, ph.id])));
        const { conflicts } = await syncTournament(tx, id);
        if (conflicts.length) {
          const { message, details } = conflictMessage(conflicts);
          throw new ConflictException({ code: ErrorCode.RESULT_LOCKED, message, details });
        }
      },
      { timeout: 30_000 },
    );
    return this.findAdmin(id);
  }

  async discardFixture(id: number) {
    const t = await this.getOrThrow(id);
    this.assertPolicy('discardFixture', t.status);
    await this.prisma.$transaction((tx) => deleteFixture(tx, id));
    return this.findAdmin(id);
  }

  async changeStatus(id: number, to: TournamentStatus) {
    const t = await this.getOrThrow(id);
    const counts = await this.matchCounts(id);
    const violation = checkTransition(t.status, to, { hasFixture: t.fixtureGeneratedAt !== null, ...counts });
    if (violation) throw this.policyError(violation);
    await this.prisma.tournament.update({ where: { id }, data: { status: to } });
    return this.findAdmin(id);
  }

  // ─────────────── Inscripciones (ADMIN+) ───────────────

  async enroll(id: number, dto: EnrollPlayerDto) {
    const t = await this.getOrThrow(id);
    const withShifts = await this.hasShifts(id);
    this.assertPolicy(withShifts ? 'enrollInShift' : 'enroll', t.status);
    const player = await this.prisma.player.findUnique({ where: { id: dto.playerId }, select: { name: true, category: true } });
    if (!player) {
      throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: `No existe un jugador con id ${dto.playerId}` });
    }
    const existing = await this.prisma.tournamentPlayer.findUnique({
      where: { tournamentId_playerId: { tournamentId: id, playerId: dto.playerId } },
      select: { id: true },
    });
    if (existing) {
      throw new ConflictException({ code: ErrorCode.ALREADY_ENROLLED, message: `${player.name} ya está inscrito en este torneo.` });
    }
    await this.assertSeedFree(id, dto.seed ?? null);

    // Hándicap: la distancia SIEMPRE sale de la categoría y de la tabla del torneo
    const config = t.config as unknown as TournamentConfig;
    let category: PlayerCategory | null = null;
    if (config.rules.handicap) {
      category = dto.category ?? player.category;
      if (!category) {
        throw new BadRequestException({
          code: ErrorCode.CATEGORY_REQUIRED,
          message: `Este torneo usa hándicap: elige la categoría de ${player.name}.`,
        });
      }
    } else if (dto.category) {
      throw this.handicapDisabled();
    }
    const targetPoints = category ? readCategoryDistances(t.categoryDistances)[category] : null;
    const data = { tournamentId: id, playerId: dto.playerId, seed: dto.seed ?? null, category, targetPoints };
    // Si la ficha no tenía categoría, se le guarda la de la inscripción
    const fillPlayer = category !== null && player.category === null;
    const create = async (tx: Prisma.TransactionClient, extra: { shiftId?: number } = {}) => {
      const enrollment = await tx.tournamentPlayer.create({ data: { ...data, ...extra } });
      if (fillPlayer) await tx.player.update({ where: { id: dto.playerId }, data: { category } });
      return enrollment;
    };

    if (withShifts) {
      // Con turnos: solo en un turno sin sortear; el fixture (las fases) sigue sirviendo
      const shiftId = this.requireShift(dto.shiftId);
      const enrollment = await this.inShiftTx(id, [shiftId], (tx) => create(tx, { shiftId }));
      return { enrollment, fixtureDiscarded: false };
    }
    this.assertNoShift(dto.shiftId);
    return this.withFixtureReset(id, t.fixtureGeneratedAt !== null, (tx) => create(tx));
  }

  async updateEnrollment(id: number, enrollmentId: number, dto: UpdateEnrollmentDto) {
    const t = await this.getOrThrow(id);
    const withShifts = await this.hasShifts(id);
    this.assertPolicy(withShifts ? 'enrollInShift' : 'enroll', t.status);
    const enrollment = await this.getEnrollmentOrThrow(id, enrollmentId);
    if (dto.seed !== undefined) await this.assertSeedFree(id, dto.seed, enrollmentId);
    const data = { seed: dto.seed };

    if (withShifts) {
      // El turno actual y el nuevo deben estar sin sortear (cambiar de turno solo antes del sorteo)
      const shiftId = dto.shiftId !== undefined ? this.requireShift(dto.shiftId) : undefined;
      const touched = [enrollment.shiftId, shiftId].filter((x): x is number => x !== null && x !== undefined);
      const updated = await this.inShiftTx(id, touched, (tx) =>
        tx.tournamentPlayer.update({ where: { id: enrollmentId }, data: { ...data, shiftId } }),
      );
      return { enrollment: updated, fixtureDiscarded: false };
    }
    this.assertNoShift(dto.shiftId);
    return this.withFixtureReset(id, t.fixtureGeneratedAt !== null, (tx) =>
      tx.tournamentPlayer.update({ where: { id: enrollmentId }, data }),
    );
  }

  /**
   * Hándicap: cambia la categoría de un inscrito y con ella su distancia. No toca grupos ni fixture.
   * Bloqueado (409 CATEGORY_LOCKED) si ese jugador ya jugó o está jugando una partida del torneo.
   */
  async changeEnrollmentCategory(id: number, enrollmentId: number, category: PlayerCategory) {
    await this.prisma.$transaction(async (tx) => {
      await lockTournament(tx, id);
      const t = await tx.tournament.findUnique({ where: { id }, select: { status: true, config: true, categoryDistances: true } });
      if (!t) throw this.notFound(id);
      this.assertPolicy('changeCategory', t.status);
      if (!(t.config as unknown as TournamentConfig).rules.handicap) throw this.handicapDisabled();
      const e = await tx.tournamentPlayer.findFirst({
        where: { id: enrollmentId, tournamentId: id },
        select: { playerId: true, player: { select: { name: true, category: true } } },
      });
      if (!e) throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Esa inscripción no existe en este torneo.' });
      if ((await this.playersWhoPlayed(tx, id, e.playerId)).size) {
        throw new ConflictException({
          code: ErrorCode.CATEGORY_LOCKED,
          message: `${e.player.name} ya jugó en este torneo: su categoría (y su distancia) ya no se puede cambiar.`,
        });
      }
      const targetPoints = readCategoryDistances(t.categoryDistances)[category];
      await tx.tournamentPlayer.update({ where: { id: enrollmentId }, data: { category, targetPoints } });
      if (e.player.category === null) await tx.player.update({ where: { id: e.playerId }, data: { category } });
    });
    return this.findAdmin(id);
  }

  /**
   * Hándicap (SUPER_ADMIN): cambia la tabla de distancias del torneo y la distancia de cada inscrito
   * con categoría. Solo hasta que se juegue la primera partida (después: 409 MATCHES_PLAYED).
   */
  async setCategoryDistances(id: number, dto: CategoryDistancesDto) {
    const table = this.distancesFrom(dto);
    await this.prisma.$transaction(async (tx) => {
      await lockTournament(tx, id);
      const t = await tx.tournament.findUnique({ where: { id }, select: { status: true, config: true } });
      if (!t) throw this.notFound(id);
      const played = await tx.match.count({ where: { phase: { tournamentId: id }, ...MANUALLY_PLAYED } });
      this.assertPolicy('editCategoryDistances', t.status, played);
      if (!(t.config as unknown as TournamentConfig).rules.handicap) throw this.handicapDisabled();
      await tx.tournament.update({ where: { id }, data: { categoryDistances: table as unknown as Prisma.InputJsonValue } });
      await this.applyDistances(tx, id, table);
    });
    return this.findAdmin(id);
  }

  async withdraw(id: number, enrollmentId: number) {
    const t = await this.getOrThrow(id);
    const withShifts = await this.hasShifts(id);
    this.assertPolicy(withShifts ? 'enrollInShift' : 'enroll', t.status);
    const enrollment = await this.getEnrollmentOrThrow(id, enrollmentId);
    if (withShifts) {
      const touched = enrollment.shiftId !== null ? [enrollment.shiftId] : [];
      const removed = await this.inShiftTx(id, touched, (tx) => tx.tournamentPlayer.delete({ where: { id: enrollmentId } }));
      return { enrollment: removed, fixtureDiscarded: false };
    }
    return this.withFixtureReset(id, t.fixtureGeneratedAt !== null, (tx) =>
      tx.tournamentPlayer.delete({ where: { id: enrollmentId } }),
    );
  }

  // ─────────────── Turnos: ayudantes de inscripción ───────────────

  private async hasShifts(tournamentId: number) {
    return (await this.prisma.tournamentShift.count({ where: { tournamentId } })) > 0;
  }

  private assertShiftFormat(config: TournamentConfig) {
    const problem = shiftFormatProblem(config);
    if (problem) throw new BadRequestException({ code: ErrorCode.INVALID_CONFIG, message: problem });
  }

  private requireShift(shiftId: number | null | undefined): number {
    if (!shiftId) throw new BadRequestException({ code: ErrorCode.SHIFT_REQUIRED, message: 'Este torneo tiene turnos: elige el turno del jugador.' });
    return shiftId;
  }

  private assertNoShift(shiftId: number | null | undefined) {
    if (shiftId) throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Este torneo no tiene turnos.' });
  }

  /**
   * Cambia inscripciones de turnos sin sortear, con el torneo bloqueado (así no se cruza con un
   * sorteo del mismo turno). Rechaza turnos de otro torneo (404) o ya sorteados (409 SHIFT_DRAWN).
   */
  private inShiftTx<T>(tournamentId: number, shiftIds: number[], op: (tx: Prisma.TransactionClient) => Promise<T>) {
    return this.prisma.$transaction(async (tx) => {
      await lockTournament(tx, tournamentId);
      for (const shiftId of new Set(shiftIds)) {
        const shift = await tx.tournamentShift.findFirst({ where: { id: shiftId, tournamentId }, select: { startsAt: true, groupsDrawnAt: true } });
        if (!shift) throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Ese turno no existe en este torneo.' });
        if (shift.groupsDrawnAt) {
          throw new ConflictException({
            code: ErrorCode.SHIFT_DRAWN,
            message: `Los grupos del turno del ${shiftLabel(shift.startsAt)} ya se sortearon: sus inscripciones ya no se pueden cambiar.`,
          });
        }
      }
      return op(tx);
    });
  }

  /** "Generar cuadro" con turnos: todos los turnos con inscritos sorteados y nadie sin turno. */
  private async assertShiftsDrawn(tx: Prisma.TransactionClient, tournamentId: number) {
    const shifts = await tx.tournamentShift.findMany({ where: { tournamentId }, select: { id: true, groupsDrawnAt: true } });
    if (!shifts.length) return;
    const players = await tx.tournamentPlayer.findMany({
      where: { tournamentId },
      select: { shiftId: true, withdrawnAt: true, checkInStatus: true },
    });
    const status = shiftStatus(shifts, players);
    if (status.pendingShifts || status.unassigned) {
      const parts = [
        status.pendingShifts ? `${status.pendingShifts} ${status.pendingShifts === 1 ? 'turno' : 'turnos'} sin sortear` : null,
        status.unassigned ? `${status.unassigned} ${status.unassigned === 1 ? 'inscrito' : 'inscritos'} sin turno` : null,
      ].filter(Boolean);
      throw new ConflictException({
        code: ErrorCode.SHIFTS_PENDING,
        message: `Todavía no se puede generar el cuadro: hay ${parts.join(' y ')}.`,
      });
    }
  }

  // ─────────────── Grupos (SUPER_ADMIN, antes de la primera partida) ───────────────

  async movePlayer(id: number, dto: MovePlayerDto) {
    return this.rearrangeGroups(id, (groups) => {
      const from = groups.find((g) => g.members.some((m) => m.tournamentPlayerId === dto.enrollmentId));
      const to = groups.find((g) => g.id === dto.toGroupId);
      if (!from) throw this.badGroups('Ese jugador no está en ningún grupo de este torneo.');
      if (!to) throw this.badGroups('El grupo destino no pertenece a la fase de grupos de este torneo.');
      if (from === to) throw this.badGroups('El jugador ya está en ese grupo.');
      const member = from.members.find((m) => m.tournamentPlayerId === dto.enrollmentId)!;
      from.members = from.members.filter((m) => m !== member);
      to.members.push(member);
    });
  }

  async swapPlayers(id: number, dto: SwapPlayersDto) {
    return this.rearrangeGroups(id, (groups) => {
      const find = (enrollmentId: number) => {
        const group = groups.find((g) => g.members.some((m) => m.tournamentPlayerId === enrollmentId));
        if (!group) throw this.badGroups('Ese jugador no está en ningún grupo de este torneo.');
        return { group, member: group.members.find((m) => m.tournamentPlayerId === enrollmentId)! };
      };
      const a = find(dto.enrollmentIdA);
      const b = find(dto.enrollmentIdB);
      if (a.group === b.group) throw this.badGroups('Los dos jugadores ya están en el mismo grupo.');
      a.group.members = a.group.members.map((m) => (m === a.member ? b.member : m));
      b.group.members = b.group.members.map((m) => (m === b.member ? a.member : m));
    });
  }

  /**
   * Aplica un cambio de grupos y regenera las partidas.
   * Sin turnos: toda la fase de grupos, antes de la primera partida; el cuadro no cambia (sus lugares
   * apuntan a "1º Grupo A", etc.).
   * Con turnos: solo entre grupos del MISMO turno, mientras ninguna partida de ese turno haya empezado;
   * se rehacen solo las partidas de los grupos que cambiaron (con la hora del turno y la mesa del grupo).
   */
  private async rearrangeGroups(id: number, change: (groups: (GroupPlan & { id: number })[]) => void) {
    const t = await this.getOrThrow(id);
    const withShifts = await this.hasShifts(id);
    this.assertPolicy(withShifts ? 'drawShift' : 'moveGroupPlayers', t.status, withShifts ? 0 : (await this.matchCounts(id)).playedMatches);

    await this.prisma.$transaction(
      async (tx) => {
        await lockTournament(tx, id);
        const phase = await tx.phase.findFirst({ where: { tournamentId: id, type: 'GRUPOS' }, orderBy: { order: 'asc' } });
        if (!phase) throw this.badGroups('Este torneo no tiene fase de grupos (o aún no se generó el fixture).');
        const rows = await tx.group.findMany({
          where: { phaseId: phase.id },
          orderBy: GROUP_ORDER,
          include: {
            players: {
              include: { tournamentPlayer: { select: { id: true, playerId: true, seed: true, player: { select: { name: true } } } } },
            },
          },
        });
        const groups = rows.map((g) => ({
          id: g.id,
          key: g.number !== null ? String(g.number) : g.name.replace(/^Grupo /, ''),
          name: g.name,
          members: g.players.map(({ tournamentPlayer: tp }) => ({
            tournamentPlayerId: tp.id,
            playerId: tp.playerId,
            seed: tp.seed,
            name: tp.player.name,
          })),
        }));
        const before = new Map(groups.map((g) => [g.id, g.members.map((m) => m.tournamentPlayerId).sort((a, b) => a - b).join(',')]));
        change(groups);
        const changed = groups.filter((g) => before.get(g.id) !== g.members.map((m) => m.tournamentPlayerId).sort((a, b) => a - b).join(','));

        const settings = phase.settings as { legs?: 1 | 2; qualification?: { qualifiersPerGroup?: number; bestRanked?: { position: number } | null } };
        const scope = withShifts ? groups.filter((g) => rows.find((r) => r.id === g.id)!.shiftId === rows.find((r) => r.id === changed[0]?.id)?.shiftId) : groups;
        if (withShifts) {
          const shiftIds = new Set(changed.map((g) => rows.find((r) => r.id === g.id)!.shiftId));
          if (shiftIds.size > 1) throw this.badGroups('Solo se puede mover o intercambiar jugadores entre grupos del mismo turno.');
          const shiftId = [...shiftIds][0] ?? null;
          if (shiftId !== null && (await startedShifts(tx, phase.id, rows)).has(shiftId)) {
            throw new ConflictException({
              code: ErrorCode.SHIFT_STARTED,
              message: 'Ese turno ya empezó (tiene partidas en juego o jugadas): sus grupos ya no se pueden cambiar.',
            });
          }
        }
        const problem = groupSizeProblem(
          scope.map((g) => g.members.length),
          settings.qualification?.qualifiersPerGroup ?? 0,
          settings.qualification?.bestRanked?.position ?? null,
        );
        if (problem) throw this.badGroups(problem);

        // Orden dentro del grupo: por siembra y nombre (partidas reproducibles)
        for (const g of groups) {
          g.members.sort((a, b) => (a.seed ?? 999) - (b.seed ?? 999) || a.name.localeCompare(b.name, 'es'));
        }
        const rebuild = withShifts ? changed : groups;
        const phaseIndex = phase.order - 1;
        for (const g of rebuild) {
          await tx.groupPlayer.deleteMany({ where: { groupId: g.id } });
          await tx.groupPlayer.createMany({ data: g.members.map((m) => ({ groupId: g.id, tournamentPlayerId: m.tournamentPlayerId })) });
        }
        if (withShifts) {
          await tx.match.deleteMany({ where: { groupId: { in: rebuild.map((g) => g.id) } } });
        } else {
          await tx.match.deleteMany({ where: { phaseId: phase.id } });
        }
        await createMatches(tx, phase.id, phaseIndex, groupMatches(phaseIndex, rebuild, settings.legs ?? 1), {
          phaseIds: new Map([[phaseIndex, phase.id]]),
          groupIds: new Map(rebuild.map((g) => [`${phaseIndex}:${g.key}`, g.id])),
          matchIds: new Map(),
        });
        if (withShifts) {
          // Las partidas nuevas toman la hora del turno y la mesa de su grupo; P1, P2… siguen el orden de los turnos
          for (const g of rebuild) {
            const row = rows.find((r) => r.id === g.id)!;
            const shift = row.shiftId ? await tx.tournamentShift.findUnique({ where: { id: row.shiftId }, select: { startsAt: true } }) : null;
            await tx.match.updateMany({
              where: { groupId: g.id },
              data: { scheduledAt: shift?.startsAt ?? null, venueName: row.venueName, tableNumber: row.tableNumber },
            });
          }
          await renumberGroupPhaseMatches(tx, id);
          const { conflicts } = await syncTournament(tx, id);
          if (conflicts.length) {
            const { message, details } = conflictMessage(conflicts);
            throw new ConflictException({ code: ErrorCode.RESULT_LOCKED, message, details });
          }
        }
      },
      { timeout: 30_000 },
    );
    return this.findAdmin(id);
  }

  // ─────────────── Ayudantes ───────────────

  private async list(
    where: Prisma.TournamentWhereInput,
    query: { page?: number; limit?: number },
    direction: 'asc' | 'desc',
  ) {
    const limit = query.limit ?? 12;
    const page = query.page ?? 1;
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.tournament.count({ where }),
      this.prisma.tournament.findMany({
        where,
        orderBy: [{ startDate: direction }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
        include: { _count: { select: { players: true } } },
      }),
    ]);
    // Cuadros "con los que clasifiquen" ya generados: el resumen muestra sus lugares reales
    const autoTournaments = rows
      .filter((t) => (t.config as unknown as TournamentConfig).phases.some((p) => p.type === 'ELIMINACION' && p.entrants === AUTO_ENTRANTS))
      .map((t) => t.id);
    const knockoutPhases = autoTournaments.length
      ? await this.prisma.phase.findMany({
          where: { tournamentId: { in: autoTournaments }, type: 'ELIMINACION' },
          select: { tournamentId: true, order: true, settings: true },
        })
      : [];
    return {
      items: rows.map((t) => ({
        id: t.id,
        name: t.name,
        venue: t.venue,
        venues: t.venues,
        coverPhotoUrl: t.coverPhotoKey ? this.storage.publicUrl(t.coverPhotoKey) : null,
        startDate: dateOnly(t.startDate),
        endDate: dateOnly(t.endDate),
        status: t.status,
        playerCount: t._count.players,
        formatSummary: formatSummary(
          t.config as unknown as TournamentConfig,
          t._count.players,
          knockoutPhases.filter((p) => p.tournamentId === t.id),
        ),
        hasFixture: t.fixtureGeneratedAt !== null,
      })),
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  private async matchCounts(tournamentId: number) {
    const [total, played, finished] = await this.prisma.$transaction([
      this.prisma.match.count({ where: { phase: { tournamentId } } }),
      this.prisma.match.count({ where: { phase: { tournamentId }, ...MANUALLY_PLAYED } }),
      this.prisma.match.count({ where: { phase: { tournamentId }, status: MatchStatus.FINALIZADA } }),
    ]);
    return { totalMatches: total, playedMatches: played, pendingMatches: total - finished };
  }

  /** Ejecuta un cambio de inscripciones y, si había fixture, lo descarta (quedaría desactualizado). */
  private async withFixtureReset<T>(id: number, hadFixture: boolean, op: (tx: Prisma.TransactionClient) => Promise<T>) {
    const result = await this.prisma.$transaction(async (tx) => {
      const r = await op(tx);
      if (hadFixture) await deleteFixture(tx, id);
      return r;
    });
    return { enrollment: result, fixtureDiscarded: hadFixture };
  }

  private async getOrThrow(id: number) {
    const t = await this.prisma.tournament.findUnique({ where: { id } });
    if (!t) throw this.notFound(id);
    return t;
  }

  private async getEnrollmentOrThrow(tournamentId: number, enrollmentId: number) {
    const e = await this.prisma.tournamentPlayer.findFirst({ where: { id: enrollmentId, tournamentId }, select: { id: true, shiftId: true } });
    if (!e) {
      throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Esa inscripción no existe en este torneo.' });
    }
    return e;
  }

  private async assertSeedFree(tournamentId: number, seed: number | null, exceptEnrollmentId?: number) {
    if (seed === null) return;
    const taken = await this.prisma.tournamentPlayer.findFirst({
      where: { tournamentId, seed, ...(exceptEnrollmentId ? { id: { not: exceptEnrollmentId } } : {}) },
      select: { player: { select: { name: true } } },
    });
    if (taken) {
      throw new ConflictException({
        code: ErrorCode.SEED_TAKEN,
        message: `La siembra ${seed} ya la tiene ${taken.player.name}.`,
      });
    }
  }

  private handicapDisabled() {
    return new BadRequestException({
      code: ErrorCode.HANDICAP_DISABLED,
      message: 'Este torneo no usa hándicap: no tiene categorías ni tabla de distancias.',
    });
  }

  /** Tabla limpia (solo las 6 categorías) a partir del DTO, o la de por defecto. */
  private distancesFrom(dto: CategoryDistancesDto | undefined): CategoryDistances {
    if (!dto) return { ...DEFAULT_CATEGORY_DISTANCES };
    return Object.fromEntries(PLAYER_CATEGORIES.map((c) => [c, dto[c]])) as CategoryDistances;
  }

  /** Distancia de cada inscrito con categoría = la de la tabla (consultas de a una: estamos en una transacción). */
  private async applyDistances(tx: Prisma.TransactionClient, tournamentId: number, table: CategoryDistances) {
    for (const category of PLAYER_CATEGORIES) {
      await tx.tournamentPlayer.updateMany({ where: { tournamentId, category }, data: { targetPoints: table[category] } });
    }
  }

  /**
   * El formato (solo en BORRADOR) activó o quitó el hándicap. Al activarlo: tabla por defecto y cada
   * inscrito toma la categoría de su ficha (los que no tienen quedan sin categoría hasta que el ADMIN
   * la elija). Al quitarlo: sin tabla, sin categorías ni distancias propias.
   */
  private async toggleHandicap(tx: Prisma.TransactionClient, tournamentId: number, on: boolean, stored: unknown) {
    if (!on) {
      await tx.tournament.update({ where: { id: tournamentId }, data: { categoryDistances: Prisma.DbNull } });
      await tx.tournamentPlayer.updateMany({ where: { tournamentId }, data: { category: null, targetPoints: null } });
      return;
    }
    const table = readCategoryDistances(stored);
    await tx.tournament.update({ where: { id: tournamentId }, data: { categoryDistances: table as unknown as Prisma.InputJsonValue } });
    const rows = await tx.tournamentPlayer.findMany({ where: { tournamentId }, select: { id: true, player: { select: { category: true } } } });
    for (const row of rows) {
      const category = row.player.category;
      await tx.tournamentPlayer.update({
        where: { id: row.id },
        data: { category, targetPoints: category ? table[category] : null },
      });
    }
  }

  /**
   * Jugadores con alguna partida EN_JUEGO o terminada a mano en el torneo (o solo `playerId`, si se pasa).
   * Un W.O. automático (p. ej. el rival no se presentó) no cuenta: ese jugador todavía no jugó.
   */
  private async playersWhoPlayed(db: Prisma.TransactionClient, tournamentId: number, playerId?: number) {
    const rows = await db.match.findMany({
      where: {
        phase: { tournamentId },
        AND: [MANUALLY_PLAYED, ...(playerId ? [{ OR: [{ playerAId: playerId }, { playerBId: playerId }] }] : [])],
      },
      select: { playerAId: true, playerBId: true },
    });
    const ids = new Set<number>();
    for (const r of rows) {
      for (const pid of [r.playerAId, r.playerBId]) if (pid !== null && (!playerId || pid === playerId)) ids.add(pid);
    }
    return ids;
  }

  private assertConfig(config: TournamentConfig) {
    const result = validateTournamentConfig(config);
    if (!result.valid) throw this.invalidConfig(result.errors);
  }

  /** Sedes sin nombres ni ids repetidos (las partidas guardan el nombre de la sede). */
  private assertVenues(venues: { id: string; name: string }[] | null | undefined) {
    if (!venues?.length) return;
    const dup = (values: string[]) => values.find((v, i) => values.indexOf(v) !== i);
    const name = dup(venues.map((v) => v.name.trim().toLocaleLowerCase('es')));
    const id = dup(venues.map((v) => v.id));
    if (name || id) {
      throw new BadRequestException({
        code: ErrorCode.VALIDATION_ERROR,
        message: name ? `La sede "${name}" está repetida.` : `El id de sede "${id}" está repetido.`,
      });
    }
  }

  private assertDates(start: string, end: string | null) {
    if (end && end.slice(0, 10) < start.slice(0, 10)) {
      throw new BadRequestException({
        code: ErrorCode.VALIDATION_ERROR,
        message: 'La fecha de fin no puede ser anterior a la de inicio.',
      });
    }
  }

  private assertPolicy(action: TournamentAction, status: TournamentStatus, playedMatches = 0) {
    const violation = checkAction(action, status, { playedMatches });
    if (violation) throw this.policyError(violation);
  }

  private policyError(v: PolicyViolation) {
    return new ConflictException({ code: v.code, message: v.message });
  }

  private invalidConfig(issues: ConfigIssue[], playerCount?: number) {
    return new BadRequestException({
      code: ErrorCode.INVALID_CONFIG,
      message:
        playerCount !== undefined
          ? `El formato no funciona con los ${playerCount} jugadores inscritos.`
          : 'El formato del torneo no es válido.',
      details: issues.map((i) => i.message),
    });
  }

  private badGroups(message: string) {
    return new BadRequestException({ code: ErrorCode.INVALID_GROUPS, message });
  }

  private notFound(id: number) {
    return new NotFoundException({ code: ErrorCode.NOT_FOUND, message: `No existe un torneo con id ${id}` });
  }
}
