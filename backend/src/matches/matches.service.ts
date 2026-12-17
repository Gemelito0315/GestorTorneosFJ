import { BadRequestException, ConflictException, HttpException, Injectable, NotFoundException } from '@nestjs/common';
import type { AuthUser } from '../auth/auth.types.js';
import { ErrorCode } from '../common/errors/error-codes.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ImageService } from '../storage/image.service.js';
import { StorageService } from '../storage/storage.service.js';
import type { PhaseSettings } from '../tournaments/engine/build-fixture.js';
import {
  type PhaseType,
  effectiveBestOfSets,
  effectiveSetTiebreakMode,
  hasEqualizingInning,
  setsNeededToWin,
} from '../tournaments/engine/config.types.js';
import { advantages, matchContext } from '../tournaments/engine/match-result.js';
import { checkAction } from '../tournaments/engine/tournament-policy.js';
import { TOURNAMENT_DETAIL_INCLUDE, toTournamentDetail } from '../tournaments/tournament-views.js';
import type {
  AnnulResultDto,
  MatchResultDto,
  ResolveTieDto,
  RetirePlayerDto,
  SaveSetMatchDto,
  ScheduleMatchDto,
  WalkoverDto,
} from './dto/match.dto.js';
import {
  MatchOpError,
  annulResult,
  previewRetirement,
  recordWalkover,
  resolveTie,
  retirePlayer,
  saveResult,
  saveSetsResult,
  scheduleMatch,
  setMatchStatus,
} from './match-operations.js';

const TX_OPTIONS = { timeout: 30_000 } as const;

@Injectable()
export class MatchesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly image: ImageService,
  ) {}

  /** Partida + reglas que aplican (distancia y ventaja de cada lado) + historial, para el formulario de carga. */
  async findAdmin(matchId: number) {
    const ref = await this.prisma.match.findUnique({
      where: { id: matchId },
      select: { phase: { select: { tournamentId: true } } },
    });
    if (!ref) throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: `No existe una partida con id ${matchId}.` });
    const t = await this.prisma.tournament.findUniqueOrThrow({
      where: { id: ref.phase.tournamentId },
      include: TOURNAMENT_DETAIL_INCLUDE,
    });
    const detail = toTournamentDetail(this.storage, t, { includePrivate: true });
    const phase = detail.phases.find((p) => p.matches.some((m) => m.id === matchId))!;
    const match = phase.matches.find((m) => m.id === matchId)!;
    const rules = (phase.settings as unknown as PhaseSettings).rules;
    const own = (id: number | undefined) => t.players.find((p) => p.playerId === id)?.targetPoints ?? null;
    const equalizingInning = hasEqualizingInning(rules, phase.type as PhaseType);
    const bestOfSets = effectiveBestOfSets(rules);
    const setTiebreakMode = effectiveSetTiebreakMode(rules, phase.type as PhaseType);
    const ctx = matchContext(rules, own(match.a.player?.id), own(match.b.player?.id), equalizingInning);
    const adv = advantages(ctx);

    const logs = await this.prisma.matchResultLog.findMany({
      where: { matchId },
      orderBy: { id: 'desc' },
      take: 50,
      select: { id: true, action: true, before: true, after: true, note: true, createdAt: true, user: { select: { id: true, email: true } } },
    });

    return {
      tournament: { id: t.id, name: t.name, status: t.status },
      phase: { id: phase.id, name: phase.name, type: phase.type },
      group: phase.groups.find((g) => g.id === match.groupId)?.name ?? null,
      match,
      rules: {
        distance: rules.distance,
        handicap: rules.handicap,
        inningsLimit: rules.inningsLimit,
        allowDraws: rules.allowDraws,
        equalizingInning,
        bestOfSets,
        setsToWin: setsNeededToWin(bestOfSets),
        setTiebreakMode,
        targetA: ctx.targetA,
        targetB: ctx.targetB,
        advantageA: adv.A,
        advantageB: adv.B,
      },
      allowedActions: {
        schedule: checkAction('scheduleMatches', t.status) === null,
        enterResults: checkAction('enterResults', t.status) === null,
      },
      logs,
    };
  }

  schedule(matchId: number, dto: ScheduleMatchDto, user: AuthUser) {
    return this.run(matchId, (tx) =>
      scheduleMatch(
        tx,
        matchId,
        {
          scheduledAt: dto.scheduledAt === undefined ? undefined : dto.scheduledAt === null ? null : new Date(dto.scheduledAt),
          tableNumber: dto.tableNumber,
          venueName: dto.venueName,
        },
        user.id,
      ),
    );
  }

  setStatus(matchId: number, status: 'EN_JUEGO' | 'PENDIENTE', user: AuthUser) {
    return this.run(matchId, (tx) => setMatchStatus(tx, matchId, status, user.id));
  }

  saveResult(matchId: number, dto: MatchResultDto, user: AuthUser) {
    return this.run(matchId, (tx) =>
      saveResult(
        tx,
        matchId,
        {
          breakSide: dto.breakSide,
          caromsA: dto.caromsA,
          caromsB: dto.caromsB,
          inningsA: dto.inningsA,
          inningsB: dto.inningsB,
          highRunA: dto.highRunA,
          highRunB: dto.highRunB,
          highRunInningA: dto.highRunInningA ?? null,
          highRunInningB: dto.highRunInningB ?? null,
          tiebreakA: dto.tiebreakA ?? null,
          tiebreakB: dto.tiebreakB ?? null,
        },
        { userId: user.id, expectedUpdatedAt: dto.expectedUpdatedAt ? new Date(dto.expectedUpdatedAt) : null },
      ),
    );
  }

  saveSetsResult(matchId: number, dto: SaveSetMatchDto, user: AuthUser) {
    return this.run(matchId, (tx) =>
      saveSetsResult(
        tx,
        matchId,
        {
          sets: dto.sets.map((s) => ({
            setNumber: s.setNumber,
            breakSide: s.breakSide,
            caromsA: s.caromsA,
            caromsB: s.caromsB,
            inningsA: s.inningsA,
            inningsB: s.inningsB,
            highRunA: s.highRunA,
            highRunB: s.highRunB,
            highRunInningA: s.highRunInningA ?? null,
            highRunInningB: s.highRunInningB ?? null,
            tiebreakA: s.tiebreakA ?? null,
            tiebreakB: s.tiebreakB ?? null,
          })),
          setTiebreakAction: dto.setTiebreakAction ?? null,
          tiebreakA: dto.tiebreakA ?? null,
          tiebreakB: dto.tiebreakB ?? null,
          allowPartial: !!dto.allowPartial,
        },
        { userId: user.id, expectedUpdatedAt: dto.expectedUpdatedAt ? new Date(dto.expectedUpdatedAt) : null },
      ),
    );
  }

  walkover(matchId: number, dto: WalkoverDto, user: AuthUser) {
    return this.run(matchId, (tx) =>
      recordWalkover(tx, matchId, { winnerSide: dto.winnerSide, note: dto.note }, {
        userId: user.id,
        expectedUpdatedAt: dto.expectedUpdatedAt ? new Date(dto.expectedUpdatedAt) : null,
      }),
    );
  }

  annul(matchId: number, dto: AnnulResultDto, user: AuthUser) {
    return this.run(matchId, (tx) => annulResult(tx, matchId, { userId: user.id, note: dto.note }));
  }

  async previewRetirement(tournamentId: number, enrollmentId: number) {
    return this.translate(() => this.prisma.$transaction((tx) => previewRetirement(tx, tournamentId, enrollmentId)));
  }

  async retire(tournamentId: number, enrollmentId: number, dto: RetirePlayerDto, user: AuthUser) {
    return this.translate(() =>
      this.prisma.$transaction((tx) => retirePlayer(tx, tournamentId, enrollmentId, dto.reason, user.id), TX_OPTIONS),
    );
  }

  async resolveTie(tournamentId: number, dto: ResolveTieDto, user: AuthUser) {
    await this.translate(() =>
      this.prisma.$transaction(
        (tx) => resolveTie(tx, tournamentId, { phaseId: dto.phaseId, groupId: dto.groupId ?? null, playerIds: dto.playerIds, note: dto.note }, user.id),
        TX_OPTIONS,
      ),
    );
    return { ok: true };
  }

  /**
   * Foto de la planilla / acta / marcador (privada: solo se ve en el panel). Se puede subir o cambiar
   * mientras se pueden cargar resultados (torneo EN_CURSO). Patrón de archivos del proyecto: se guarda
   * el archivo nuevo, luego la base (si falla, se borra el nuevo) y recién después se borra el anterior.
   */
  async uploadSheetPhoto(matchId: number, photo: Express.Multer.File, user: AuthUser) {
    const match = await this.sheetTarget(matchId);
    const processed = await this.image.processSheet(photo.buffer);
    const newKey = await this.storage.save(processed.data, {
      folder: 'matches',
      extension: processed.extension,
      contentType: processed.contentType,
    });

    const oldKey = match.sheetPhotoKey;
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.match.update({ where: { id: matchId }, data: { sheetPhotoKey: newKey } });
        await tx.matchResultLog.create({
          data: {
            matchId,
            userId: user.id,
            action: 'FOTO',
            before: oldKey ? { sheetPhotoKey: oldKey } : undefined,
            after: { sheetPhotoKey: newKey },
            note: oldKey ? 'Foto de la planilla reemplazada' : 'Foto de la planilla subida',
          },
        });
      });
    } catch (error) {
      await this.storage.delete(newKey);
      throw error;
    }
    if (oldKey) await this.storage.delete(oldKey);
    return { sheetPhotoUrl: this.storage.publicUrl(newKey) };
  }

  async deleteSheetPhoto(matchId: number, user: AuthUser) {
    const match = await this.sheetTarget(matchId);
    if (!match.sheetPhotoKey) return { ok: true };
    const oldKey = match.sheetPhotoKey;
    await this.prisma.$transaction(async (tx) => {
      await tx.match.update({ where: { id: matchId }, data: { sheetPhotoKey: null } });
      await tx.matchResultLog.create({
        data: {
          matchId,
          userId: user.id,
          action: 'FOTO',
          before: { sheetPhotoKey: oldKey },
          after: { sheetPhotoKey: null },
          note: 'Foto de la planilla eliminada',
        },
      });
    });
    await this.storage.delete(oldKey);
    return { ok: true };
  }

  /** Partida de la foto: debe existir y el torneo debe permitir cargar resultados (policy). */
  private async sheetTarget(matchId: number) {
    const match = await this.prisma.match.findUnique({
      where: { id: matchId },
      select: { sheetPhotoKey: true, phase: { select: { tournament: { select: { status: true } } } } },
    });
    if (!match) {
      throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: `No existe una partida con id ${matchId}.` });
    }
    const violation = checkAction('enterResults', match.phase.tournament.status);
    if (violation) throw new ConflictException({ code: violation.code, message: violation.message });
    return match;
  }

  // ─────────────── Ayudantes ───────────────

  /** Ejecuta la operación en una transacción y devuelve la partida actualizada. */
  private async run(matchId: number, op: (tx: Prisma.TransactionClient) => Promise<unknown>) {
    await this.translate(() => this.prisma.$transaction((tx) => op(tx), TX_OPTIONS));
    return this.findAdmin(matchId);
  }

  private async translate<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      if (error instanceof MatchOpError) throw this.toHttp(error);
      throw error;
    }
  }

  private toHttp(e: MatchOpError): HttpException {
    const body = { code: e.code, message: e.message, ...(e.details ? { details: e.details } : {}) };
    if (e.status === 404) return new NotFoundException(body);
    if (e.status === 400) return new BadRequestException(body);
    return new ConflictException(body);
  }
}
