/**
 * Estadísticas de jugadores, historial, cara a cara y ranking. Todo se agrega en PostgreSQL a partir
 * de playerMatchRows() (una sola definición de qué cuenta); acá solo se suman unas pocas filas ya
 * agregadas (una por fase jugada) y se arman las respuestas. Nunca se cargan todas las partidas.
 *
 * La posición final por torneo NO se calcula acá: está precalculada en TournamentPlayer.placement
 * (la escribe syncTournament, ver engine/placement.ts).
 */
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ErrorCode } from '../common/errors/error-codes.js';
import { normalizeText } from '../common/utils/text.js';
import type { Env } from '../config/env.validation.js';
import { Prisma } from '../generated/prisma/client.js';
import { PUBLIC_PLAYER_SELECT } from '../players/players.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { StorageService } from '../storage/storage.service.js';
import type { PhaseSettings } from '../tournaments/engine/build-fixture.js';
import type { PlayerCategory } from '../tournaments/engine/categories.js';
import { advantages, targetFor } from '../tournaments/engine/match-result.js';
import type { Placement } from '../tournaments/engine/placement.js';
import { dateOnly, toPublicPlayer } from '../tournaments/tournament-views.js';
import type {
  HeadToHeadDto,
  HistoryItemDto,
  HistoryPageDto,
  MatchMarkDto,
  PlayerMatchesQueryDto,
  PlayerStatsDto,
  PlayerTournamentDto,
  RankingItemDto,
  RankingPageDto,
  RankingQueryDto,
} from './dto/stats.dto.js';
import {
  AGGREGATE_COLUMNS,
  BEST_MATCH_ORDER,
  HIGH_RUN_ORDER,
  type MatchRowFilter,
  playerMatchRows,
} from './player-match-rows.js';
import {
  type MatchMark,
  type Totals,
  average,
  best,
  compareBestMatch,
  compareHighRun,
  sumTotals,
  toStatLine,
} from './stats-math.js';

const PUBLIC_STATUSES = ['PROGRAMADO', 'EN_CURSO', 'FINALIZADO'] as const;
const HISTORY_LIMIT = 10;
const RANKING_LIMIT = 20;

type PhaseTotalsRow = Totals & { tournamentId: number; phaseId: number };

/** Columnas de una partida "destacada" (mejor promedio / mayor serie) con rival y torneo. */
interface MarkRow {
  matchId: number;
  tournamentId: number;
  playerId: number;
  caroms: number;
  innings: number;
  highRun: number;
  highRunInning: number | null;
  playedAt: Date | null;
  roundName: string | null;
  phaseName: string;
  tournamentName: string;
  oppId: number;
  oppName: string;
  oppCity: string;
  oppCategory: PlayerCategory | null;
  oppPhotoKey: string | null;
}

const MARK_SELECT = Prisma.sql`
  pm."matchId", pm."tournamentId", pm."playerId", pm."caromsFor" AS caroms, pm.innings, pm."highRun", pm."highRunInning",
  pm."playedAt", pm."roundName", ph.name AS "phaseName", t.name AS "tournamentName",
  o.id AS "oppId", o.name AS "oppName", o.city AS "oppCity", o.category AS "oppCategory", o."photoKey" AS "oppPhotoKey"
`;
const MARK_JOINS = Prisma.sql`
  JOIN phases ph ON ph.id = pm."phaseId"
  JOIN tournaments t ON t.id = pm."tournamentId"
  JOIN players o ON o.id = pm."opponentId"
`;

@Injectable()
export class StatsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  // ─────────────────────────── Perfil ───────────────────────────

  async playerStats(playerId: number): Promise<PlayerStatsDto> {
    const player = await this.findPlayer(playerId);
    const rows = playerMatchRows({ playerId });

    const [phaseTotals, bestRows, highRunRows, enrollments] = await Promise.all([
      this.prisma.$queryRaw<PhaseTotalsRow[]>`
        WITH pm AS (${rows})
        SELECT pm."tournamentId", pm."phaseId", ${AGGREGATE_COLUMNS}
        FROM pm GROUP BY pm."tournamentId", pm."phaseId"`,
      this.prisma.$queryRaw<MarkRow[]>`
        WITH pm AS (${rows})
        SELECT DISTINCT ON (pm."tournamentId") ${MARK_SELECT}
        FROM pm ${MARK_JOINS}
        WHERE pm."withStats"
        ORDER BY pm."tournamentId", ${BEST_MATCH_ORDER}`,
      this.prisma.$queryRaw<MarkRow[]>`
        WITH pm AS (${rows})
        SELECT DISTINCT ON (pm."tournamentId") ${MARK_SELECT}
        FROM pm ${MARK_JOINS}
        WHERE pm."withStats"
        ORDER BY pm."tournamentId", ${HIGH_RUN_ORDER}`,
      this.prisma.tournamentPlayer.findMany({
        where: { playerId, tournament: { status: { in: [...PUBLIC_STATUSES] } } },
        select: {
          placement: true,
          tournament: {
            select: {
              id: true, name: true, status: true, startDate: true, endDate: true,
              phases: { select: { id: true, name: true, type: true, order: true }, orderBy: { order: 'asc' } },
            },
          },
        },
        orderBy: [{ tournament: { startDate: 'desc' } }, { tournamentId: 'desc' }],
      }),
    ]);

    const marks = (list: MarkRow[]) => new Map(list.map((r) => [r.tournamentId, r]));
    const bestBy = marks(bestRows);
    const highBy = marks(highRunRows);

    const tournaments: PlayerTournamentDto[] = enrollments.map(({ tournament: t, placement }) => {
      const phases = t.phases
        .map((ph) => ({ ph, totals: phaseTotals.find((r) => r.phaseId === ph.id) }))
        .filter((x) => x.totals)
        .map(({ ph, totals }) => ({ phaseId: ph.id, name: ph.name, type: ph.type, stats: toStatLine(totals!) }));
      const bestRow = bestBy.get(t.id);
      const highRow = highBy.get(t.id);
      return {
        id: t.id,
        name: t.name,
        status: t.status,
        startDate: dateOnly(t.startDate)!,
        endDate: dateOnly(t.endDate),
        placement: (placement as unknown as Placement | null) ?? null,
        stats: toStatLine(sumTotals(phaseTotals.filter((r) => r.tournamentId === t.id))),
        phases,
        bestMatch: bestRow ? this.toMark(bestRow) : null,
        highRunMatch: highRow ? this.toMark(highRow) : null,
      };
    });

    const bestRow = best(bestRows, (a, b) => compareBestMatch(asMark(a), asMark(b)));
    const highRow = best(highRunRows, (a, b) => compareHighRun(asMark(a), asMark(b)));

    return {
      player,
      overall: toStatLine(sumTotals(phaseTotals)),
      titles: tournaments.filter((t) => t.placement?.kind === 'CAMPEON').length,
      bestMatch: bestRow ? this.toMark(bestRow) : null,
      highRunMatch: highRow ? this.toMark(highRow) : null,
      tournaments,
      averageByTournament: [...tournaments]
        .reverse()
        .filter((t) => t.stats.innings > 0)
        .map((t) => ({ tournamentId: t.id, name: t.name, startDate: t.startDate, average: t.stats.average, innings: t.stats.innings })),
    };
  }

  // ─────────────────────────── Historial ───────────────────────────

  async playerMatches(playerId: number, query: PlayerMatchesQueryDto): Promise<HistoryPageDto> {
    await this.findPlayer(playerId);
    const limit = query.limit ?? HISTORY_LIMIT;
    const page = query.page ?? 1;
    const rows = playerMatchRows({ playerId, opponentId: query.opponentId, tournamentId: query.tournamentId });

    interface HistoryRow {
      matchId: number;
      tournamentId: number;
      tournamentName: string;
      playedAt: Date | null;
      phaseName: string;
      settings: Prisma.JsonValue;
      roundName: string | null;
      groupName: string | null;
      outcome: 'NORMAL' | 'WO' | 'RETIRO';
      outcomeNote: string | null;
      result: 'G' | 'E' | 'P';
      withStats: boolean;
      caromsFor: number | null;
      caromsAgainst: number | null;
      innings: number | null;
      highRun: number | null;
      highRunInning: number | null;
      tiebreakFor: number | null;
      tiebreakAgainst: number | null;
      ownTarget: number | null;
      oppTarget: number | null;
      oppId: number;
      oppName: string;
      oppCity: string;
      oppCategory: PlayerCategory | null;
      oppPhotoKey: string | null;
    }

    const [countRows, items] = await Promise.all([
      this.prisma.$queryRaw<{ total: number }[]>`WITH pm AS (${rows}) SELECT count(*)::int AS total FROM pm`,
      this.prisma.$queryRaw<HistoryRow[]>`
        WITH pm AS (${rows})
        SELECT pm."matchId", pm."tournamentId", t.name AS "tournamentName", pm."playedAt",
          ph.name AS "phaseName", ph.settings, pm."roundName", g.name AS "groupName",
          pm.outcome, pm."outcomeNote", pm.result, pm."withStats",
          pm."caromsFor", pm."caromsAgainst", pm.innings, pm."highRun", pm."highRunInning", pm."tiebreakFor", pm."tiebreakAgainst",
          own."targetPoints" AS "ownTarget", opp."targetPoints" AS "oppTarget",
          o.id AS "oppId", o.name AS "oppName", o.city AS "oppCity", o.category AS "oppCategory", o."photoKey" AS "oppPhotoKey"
        FROM pm
        JOIN phases ph ON ph.id = pm."phaseId"
        JOIN tournaments t ON t.id = pm."tournamentId"
        JOIN players o ON o.id = pm."opponentId"
        LEFT JOIN groups g ON g.id = pm."groupId"
        LEFT JOIN tournament_players own ON own."tournamentId" = pm."tournamentId" AND own."playerId" = pm."playerId"
        LEFT JOIN tournament_players opp ON opp."tournamentId" = pm."tournamentId" AND opp."playerId" = pm."opponentId"
        ORDER BY pm."playedAt" DESC NULLS LAST, pm."matchId" DESC
        LIMIT ${limit} OFFSET ${(page - 1) * limit}`,
    ]);
    const total = countRows[0]?.total ?? 0;

    return {
      items: items.map((r): HistoryItemDto => {
        const rules = (r.settings as unknown as PhaseSettings).rules;
        const adv = advantages({ targetA: targetFor(rules, r.ownTarget), targetB: targetFor(rules, r.oppTarget) });
        const ending = r.outcome !== 'NORMAL' ? r.outcome : r.tiebreakFor !== null ? 'DESEMPATE' : 'NORMAL';
        return {
          matchId: r.matchId,
          playedAt: r.playedAt,
          tournament: { id: r.tournamentId, name: r.tournamentName },
          phaseName: r.phaseName,
          roundName: r.roundName,
          groupName: r.groupName,
          opponent: toPublicPlayer(this.storage, { id: r.oppId, name: r.oppName, city: r.oppCity, category: r.oppCategory, photoKey: r.oppPhotoKey }),
          result: r.result,
          ending,
          note: r.outcome !== 'NORMAL' ? r.outcomeNote : null,
          caromsFor: r.withStats ? r.caromsFor : null,
          caromsAgainst: r.withStats ? r.caromsAgainst : null,
          innings: r.withStats ? r.innings : null,
          average: r.withStats ? average(r.caromsFor!, r.innings!) : null,
          highRun: r.withStats ? r.highRun : null,
          highRunInning: r.withStats && r.highRun ? r.highRunInning : null,
          // La ventaja se muestra aparte ("12 (+5) = 17"); nunca entra en las estadísticas
          advantageFor: r.withStats ? adv.A : 0,
          advantageAgainst: r.withStats ? adv.B : 0,
          tiebreakFor: r.tiebreakFor,
          tiebreakAgainst: r.tiebreakAgainst,
        };
      }),
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  // ─────────────────────────── Cara a cara ───────────────────────────

  async headToHead(aId: number, bId: number): Promise<HeadToHeadDto> {
    if (aId === bId) {
      throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Elige dos jugadores distintos para comparar' });
    }
    const [a, b] = await Promise.all([this.findPlayer(aId), this.findPlayer(bId)]);
    const totals = async (filter: MatchRowFilter) => {
      const [row] = await this.prisma.$queryRaw<Totals[]>`
        WITH pm AS (${playerMatchRows(filter)}) SELECT ${AGGREGATE_COLUMNS} FROM pm`;
      return toStatLine(row);
    };
    const [statsA, statsB] = await Promise.all([
      totals({ playerId: aId, opponentId: bId }),
      totals({ playerId: bId, opponentId: aId }),
    ]);
    return { a: { player: a, stats: statsA }, b: { player: b, stats: statsB }, played: statsA.played, draws: statsA.drawn };
  }

  // ─────────────────────────── Ranking ───────────────────────────

  async ranking(query: RankingQueryDto): Promise<RankingPageDto> {
    const type = query.type ?? 'PROMEDIO';
    const limit = query.limit ?? RANKING_LIMIT;
    const page = query.page ?? 1;
    const offset = (page - 1) * limit;
    const rows = playerMatchRows({ tournamentId: query.tournamentId });
    const city = query.city ? normalizeText(query.city) : '';
    const filters = [
      ...(city ? [Prisma.sql`p."cityNormalized" = ${city}`] : []),
      ...(query.category ? [Prisma.sql`p.category = ${query.category}::"PlayerCategory"`] : []),
    ];
    const cityWhere = filters.length ? Prisma.sql`WHERE ${Prisma.join(filters, ' AND ')}` : Prisma.empty;
    const minMatches =
      type === 'PROMEDIO'
        ? query.tournamentId
          ? this.config.get('RANKING_MIN_MATCHES_TOURNAMENT', { infer: true })
          : this.config.get('RANKING_MIN_MATCHES', { infer: true })
        : null;

    interface RankRow extends Partial<MarkRow> {
      position: number;
      pId: number;
      pName: string;
      pCity: string;
      pCategory: PlayerCategory | null;
      pPhotoKey: string | null;
      caroms: number;
      innings: number;
      highRun: number;
      matches?: number;
    }

    // Cada tipo arma su CTE "ranked" (una fila por jugador); el resto es común.
    let ranked: Prisma.Sql;
    let positionOrder: Prisma.Sql;
    let tieOrder: Prisma.Sql;
    if (type === 'PROMEDIO') {
      ranked = Prisma.sql`
        SELECT pm."playerId", ${AGGREGATE_COLUMNS}
        FROM pm WHERE pm."withStats"
        GROUP BY pm."playerId"
        HAVING count(*) >= ${minMatches}`;
      positionOrder = Prisma.sql`r.caroms::numeric / r.innings DESC`;
      tieOrder = Prisma.sql`r."playedWithStats" DESC`;
    } else {
      ranked = Prisma.sql`
        SELECT DISTINCT ON (pm."playerId") ${MARK_SELECT}
        FROM pm ${MARK_JOINS}
        WHERE pm."withStats"
        ORDER BY pm."playerId", ${type === 'PARTICULAR' ? BEST_MATCH_ORDER : HIGH_RUN_ORDER}`;
      positionOrder =
        type === 'PARTICULAR' ? Prisma.sql`r.caroms::numeric / r.innings DESC` : Prisma.sql`r."highRun" DESC`;
      tieOrder = type === 'PARTICULAR' ? Prisma.sql`r.caroms DESC` : Prisma.sql`r."playedAt" ASC NULLS LAST`;
    }

    const [countRows, list] = await Promise.all([
      this.prisma.$queryRaw<{ total: number }[]>`
        WITH pm AS (${rows}), r AS (${ranked})
        SELECT count(*)::int AS total FROM r JOIN players p ON p.id = r."playerId" ${cityWhere}`,
      this.prisma.$queryRaw<RankRow[]>`
        WITH pm AS (${rows}), r AS (${ranked})
        SELECT r.*, (RANK() OVER (ORDER BY ${positionOrder}))::int AS position,
          ${type === 'PROMEDIO' ? Prisma.sql`r."playedWithStats" AS matches,` : Prisma.empty}
          p.id AS "pId", p.name AS "pName", p.city AS "pCity", p.category AS "pCategory", p."photoKey" AS "pPhotoKey"
        FROM r JOIN players p ON p.id = r."playerId"
        ${cityWhere}
        ORDER BY position, ${tieOrder}, p."nameNormalized", p.id
        LIMIT ${limit} OFFSET ${offset}`,
    ]);
    const total = countRows[0]?.total ?? 0;

    return {
      type,
      minMatches,
      items: list.map((r): RankingItemDto => {
        const item: RankingItemDto = {
          position: r.position,
          player: toPublicPlayer(this.storage, { id: r.pId, name: r.pName, city: r.pCity, category: r.pCategory, photoKey: r.pPhotoKey }),
          average: average(r.caroms, r.innings),
          caroms: r.caroms,
          innings: r.innings,
          highRun: r.highRun,
        };
        if (type === 'PROMEDIO') item.matches = r.matches;
        else item.match = this.toMark(r as MarkRow);
        return item;
      }),
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  // ─────────────────────────── Ayudantes ───────────────────────────

  private async findPlayer(id: number) {
    const row = await this.prisma.player.findUnique({ where: { id }, select: PUBLIC_PLAYER_SELECT });
    if (!row) throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: `No existe un jugador con id ${id}` });
    return toPublicPlayer(this.storage, row);
  }

  private toMark(r: MarkRow): MatchMarkDto {
    return {
      matchId: r.matchId,
      average: average(r.caroms, r.innings),
      caroms: r.caroms,
      innings: r.innings,
      highRun: r.highRun,
      highRunInning: r.highRun ? r.highRunInning : null,
      playedAt: r.playedAt,
      tournament: { id: r.tournamentId, name: r.tournamentName },
      phaseName: r.phaseName,
      roundName: r.roundName,
      opponent: toPublicPlayer(this.storage, { id: r.oppId, name: r.oppName, city: r.oppCity, category: r.oppCategory, photoKey: r.oppPhotoKey }),
    };
  }
}

const asMark = (r: MarkRow): MatchMark => ({
  matchId: r.matchId,
  caroms: r.caroms,
  innings: r.innings,
  highRun: r.highRun,
  playedAt: r.playedAt,
});
