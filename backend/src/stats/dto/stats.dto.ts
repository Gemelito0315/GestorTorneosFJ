import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { PublicPlayerDto } from '../../players/dto/player.dto.js';
import { PLAYER_CATEGORIES, type PlayerCategory } from '../../tournaments/engine/categories.js';

// ─────────────── Entrada ───────────────

class PageQuery {
  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'page debe ser un número entero' })
  @Min(1, { message: 'page debe ser 1 o mayor' })
  page?: number;

  @ApiPropertyOptional({ default: 10, minimum: 1, maximum: 50 })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'limit debe ser un número entero' })
  @Min(1, { message: 'limit debe ser 1 o mayor' })
  @Max(50, { message: 'limit puede ser como máximo 50' })
  limit?: number;
}

export class PlayerMatchesQueryDto extends PageQuery {
  @ApiPropertyOptional({ description: 'Solo las partidas de este torneo' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'tournamentId debe ser un número entero' })
  @Min(1, { message: 'tournamentId debe ser 1 o mayor' })
  tournamentId?: number;

  @ApiPropertyOptional({ description: 'Solo las partidas contra este rival (cara a cara)' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'opponentId debe ser un número entero' })
  @Min(1, { message: 'opponentId debe ser 1 o mayor' })
  opponentId?: number;
}

export const RANKING_TYPES = ['PROMEDIO', 'PARTICULAR', 'SERIE'] as const;
export type RankingType = (typeof RANKING_TYPES)[number];

export class RankingQueryDto extends PageQuery {
  @ApiPropertyOptional({
    enum: RANKING_TYPES,
    default: 'PROMEDIO',
    description: 'PROMEDIO = promedio general (con mínimo de partidas) · PARTICULAR = mejor promedio en una partida · SERIE = mayor serie',
  })
  @IsOptional()
  @IsIn(RANKING_TYPES, { message: 'type debe ser PROMEDIO, PARTICULAR o SERIE' })
  type?: RankingType;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'tournamentId debe ser un número entero' })
  @Min(1, { message: 'tournamentId debe ser 1 o mayor' })
  tournamentId?: number;

  @ApiPropertyOptional({ example: 'Bogotá', description: 'Sin importar mayúsculas ni tildes' })
  @IsOptional()
  @IsString()
  @MaxLength(80, { message: 'La ciudad es demasiado larga' })
  city?: string;

  @ApiPropertyOptional({ enum: PLAYER_CATEGORIES, description: 'Categoría actual del jugador' })
  @IsOptional()
  @IsIn(PLAYER_CATEGORIES, { message: `La categoría debe ser una de: ${PLAYER_CATEGORIES.join(', ')}` })
  category?: PlayerCategory;
}

// ─────────────── Salida ───────────────

export class StatLineDto {
  @ApiProperty({ description: 'Partidas jugadas (incluye W.O. y retiros)' }) played: number;
  @ApiProperty() won: number;
  @ApiProperty() drawn: number;
  @ApiProperty() lost: number;
  @ApiProperty({ description: '% de victorias (1 decimal)' }) winRate: number;
  @ApiProperty({ description: 'Partidas con números (sin W.O. ni retiros)' }) playedWithStats: number;
  @ApiProperty({ description: 'Carambolas reales (sin ventaja de hándicap ni desempate)' }) caroms: number;
  @ApiProperty() caromsAgainst: number;
  @ApiProperty() innings: number;
  @ApiProperty({ description: 'Carambolas ÷ entradas (3 decimales)' }) average: number;
  @ApiProperty() highRun: number;
  @ApiProperty({ type: Number, nullable: true, description: 'Entrada de la mayor serie, la primera vez que la hizo (null sin serie o sin el dato)' })
  highRunInning: number | null;
  @ApiProperty({ description: 'Mejor promedio en una sola partida (promedio particular, 3 decimales)' }) bestMatchAverage: number;
}

export class TournamentRefDto {
  @ApiProperty() id: number;
  @ApiProperty() name: string;
}

export class MatchMarkDto {
  @ApiProperty() matchId: number;
  @ApiProperty({ description: 'Promedio de esa partida' }) average: number;
  @ApiProperty() caroms: number;
  @ApiProperty() innings: number;
  @ApiProperty() highRun: number;
  @ApiProperty({ type: Number, nullable: true, description: 'Entrada de la mayor serie en esa partida' }) highRunInning: number | null;
  @ApiProperty({ type: String, nullable: true }) playedAt: Date | null;
  @ApiProperty({ type: TournamentRefDto }) tournament: TournamentRefDto;
  @ApiProperty() phaseName: string;
  @ApiProperty({ type: String, nullable: true }) roundName: string | null;
  @ApiProperty({ type: PublicPlayerDto }) opponent: PublicPlayerDto;
}

export class PlacementDto {
  @ApiProperty({ enum: ['CAMPEON', 'SUBCAMPEON', 'TERCERO', 'CUARTO', 'ELIMINADO', 'POSICION', 'RETIRADO', 'EN_COMPETENCIA'] })
  kind: string;
  @ApiProperty({ example: 'Semifinal' }) label: string;
  @ApiProperty({ type: Number, nullable: true }) rank: number | null;
  @ApiProperty() decided: boolean;
  @ApiProperty() phaseName: string;
  @ApiProperty({ type: String, nullable: true }) roundName: string | null;
  @ApiProperty({ type: String, nullable: true }) groupName: string | null;
  @ApiProperty({ type: Number, nullable: true }) position: number | null;
  @ApiProperty() withdrawn: boolean;
}

export class PhaseStatsDto {
  @ApiProperty() phaseId: number;
  @ApiProperty() name: string;
  @ApiProperty() type: string;
  @ApiProperty({ type: StatLineDto }) stats: StatLineDto;
}

export class PlayerTournamentDto {
  @ApiProperty() id: number;
  @ApiProperty() name: string;
  @ApiProperty({ enum: ['PROGRAMADO', 'EN_CURSO', 'FINALIZADO'] }) status: string;
  @ApiProperty({ example: '2026-12-01' }) startDate: string;
  @ApiProperty({ type: String, nullable: true }) endDate: string | null;
  @ApiProperty({ type: PlacementDto, nullable: true, description: 'null = sin fixture todavía' }) placement: PlacementDto | null;
  @ApiProperty({ type: StatLineDto }) stats: StatLineDto;
  @ApiProperty({ type: PhaseStatsDto, isArray: true }) phases: PhaseStatsDto[];
  @ApiProperty({ type: MatchMarkDto, nullable: true }) bestMatch: MatchMarkDto | null;
  @ApiProperty({ type: MatchMarkDto, nullable: true }) highRunMatch: MatchMarkDto | null;
}

export class AveragePointDto {
  @ApiProperty() tournamentId: number;
  @ApiProperty() name: string;
  @ApiProperty() startDate: string;
  @ApiProperty() average: number;
  @ApiProperty() innings: number;
}

export class PlayerStatsDto {
  @ApiProperty({ type: PublicPlayerDto }) player: PublicPlayerDto;
  @ApiProperty({ type: StatLineDto }) overall: StatLineDto;
  @ApiProperty({ description: 'Torneos ganados' }) titles: number;
  @ApiProperty({ type: MatchMarkDto, nullable: true }) bestMatch: MatchMarkDto | null;
  @ApiProperty({ type: MatchMarkDto, nullable: true }) highRunMatch: MatchMarkDto | null;
  @ApiProperty({ type: PlayerTournamentDto, isArray: true, description: 'Del más reciente al más antiguo' })
  tournaments: PlayerTournamentDto[];
  @ApiProperty({ type: AveragePointDto, isArray: true, description: 'Promedio por torneo, del más antiguo al más reciente' })
  averageByTournament: AveragePointDto[];
}

export class HistoryItemDto {
  @ApiProperty() matchId: number;
  @ApiProperty({ type: String, nullable: true }) playedAt: Date | null;
  @ApiProperty({ type: TournamentRefDto }) tournament: TournamentRefDto;
  @ApiProperty() phaseName: string;
  @ApiProperty({ type: String, nullable: true }) roundName: string | null;
  @ApiProperty({ type: String, nullable: true }) groupName: string | null;
  @ApiProperty({ type: PublicPlayerDto }) opponent: PublicPlayerDto;
  @ApiProperty({ enum: ['G', 'E', 'P'] }) result: 'G' | 'E' | 'P';
  @ApiProperty({ enum: ['NORMAL', 'WO', 'RETIRO', 'DESEMPATE'] }) ending: 'NORMAL' | 'WO' | 'RETIRO' | 'DESEMPATE';
  @ApiProperty({ type: String, nullable: true }) note: string | null;
  @ApiProperty({ type: Number, nullable: true }) caromsFor: number | null;
  @ApiProperty({ type: Number, nullable: true }) caromsAgainst: number | null;
  @ApiProperty({ type: Number, nullable: true }) innings: number | null;
  @ApiProperty({ type: Number, nullable: true, description: 'Promedio de la partida (null en W.O./retiro)' }) average: number | null;
  @ApiProperty({ type: Number, nullable: true }) highRun: number | null;
  @ApiProperty({ type: Number, nullable: true, description: 'Entrada de la mayor serie (null sin serie o sin el dato)' }) highRunInning: number | null;
  @ApiProperty({ description: 'Ventaja de hándicap propia (0 sin hándicap). NO cuenta para estadísticas' }) advantageFor: number;
  @ApiProperty() advantageAgainst: number;
  @ApiProperty({ type: Number, nullable: true }) tiebreakFor: number | null;
  @ApiProperty({ type: Number, nullable: true }) tiebreakAgainst: number | null;
}

export class HistoryPageDto {
  @ApiProperty({ type: HistoryItemDto, isArray: true }) items: HistoryItemDto[];
  @ApiProperty() total: number;
  @ApiProperty() page: number;
  @ApiProperty() limit: number;
  @ApiProperty() totalPages: number;
}

export class HeadToHeadSideDto {
  @ApiProperty({ type: PublicPlayerDto }) player: PublicPlayerDto;
  @ApiProperty({ type: StatLineDto, description: 'Solo en las partidas entre los dos' }) stats: StatLineDto;
}

export class HeadToHeadDto {
  @ApiProperty({ type: HeadToHeadSideDto }) a: HeadToHeadSideDto;
  @ApiProperty({ type: HeadToHeadSideDto }) b: HeadToHeadSideDto;
  @ApiProperty() played: number;
  @ApiProperty() draws: number;
}

export class RankingItemDto {
  @ApiProperty({ description: 'Puesto (empates exactos comparten puesto)' }) position: number;
  @ApiProperty({ type: PublicPlayerDto }) player: PublicPlayerDto;
  @ApiProperty({ description: 'PROMEDIO / PARTICULAR: promedio · SERIE: 0 si no aplica' }) average: number;
  @ApiProperty() caroms: number;
  @ApiProperty() innings: number;
  @ApiProperty() highRun: number;
  @ApiPropertyOptional({ description: 'PROMEDIO: partidas con números' }) matches?: number;
  @ApiPropertyOptional({ type: MatchMarkDto, description: 'PARTICULAR / SERIE: la partida' }) match?: MatchMarkDto;
}

export class RankingPageDto {
  @ApiProperty({ enum: RANKING_TYPES }) type: RankingType;
  @ApiProperty({ type: Number, nullable: true, description: 'Solo PROMEDIO: mínimo de partidas con números' })
  minMatches: number | null;
  @ApiProperty({ type: RankingItemDto, isArray: true }) items: RankingItemDto[];
  @ApiProperty() total: number;
  @ApiProperty() page: number;
  @ApiProperty() limit: number;
  @ApiProperty() totalPages: number;
}
