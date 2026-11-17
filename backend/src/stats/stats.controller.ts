import { Controller, Get, Query } from '@nestjs/common';
import { ApiBadRequestResponse, ApiNotFoundResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../auth/decorators/auth.decorators.js';
import { IdParam } from '../common/pipes/id-param.js';
import {
  HeadToHeadDto,
  HistoryPageDto,
  PlayerMatchesQueryDto,
  PlayerStatsDto,
  RankingPageDto,
  RankingQueryDto,
} from './dto/stats.dto.js';
import { StatsService } from './stats.service.js';

/**
 * Estadísticas públicas (sin email ni datos de cuenta). Promedios, series y carambolas excluyen
 * W.O., retiros, la ventaja del hándicap y los tiros de desempate; esas partidas sí cuentan para
 * PJ/PG/PP (misma regla que las tablas de posiciones).
 */
@ApiTags('stats')
@Public()
@Controller()
export class StatsController {
  constructor(private readonly stats: StatsService) {}

  @Get('players/:id/stats')
  @ApiOperation({ summary: 'Estadísticas de un jugador: globales, mejores marcas y por torneo (con posición final)' })
  @ApiOkResponse({ type: PlayerStatsDto })
  @ApiNotFoundResponse()
  playerStats(@IdParam() id: number) {
    return this.stats.playerStats(id);
  }

  @Get('players/:id/matches')
  @ApiOperation({ summary: 'Historial de partidas terminadas (paginado; filtro por torneo o rival)' })
  @ApiOkResponse({ type: HistoryPageDto })
  @ApiNotFoundResponse()
  playerMatches(@IdParam() id: number, @Query() query: PlayerMatchesQueryDto) {
    return this.stats.playerMatches(id, query);
  }

  @Get('players/:id/head-to-head/:opponentId')
  @ApiOperation({ summary: 'Cara a cara: victorias y estadísticas de cada uno en las partidas entre los dos' })
  @ApiOkResponse({ type: HeadToHeadDto })
  @ApiBadRequestResponse({ description: 'Los dos jugadores son el mismo' })
  @ApiNotFoundResponse()
  headToHead(@IdParam() id: number, @IdParam('opponentId') opponentId: number) {
    return this.stats.headToHead(id, opponentId);
  }

  @Get('stats/ranking')
  @ApiOperation({
    summary: 'Ranking público: promedio general (con mínimo de partidas), mejor promedio particular o mayor serie',
  })
  @ApiOkResponse({ type: RankingPageDto })
  ranking(@Query() query: RankingQueryDto) {
    return this.stats.ranking(query);
  }
}
