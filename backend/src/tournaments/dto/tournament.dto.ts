import { ApiProperty, ApiPropertyOptional, PartialType, PickType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { TOURNAMENT_STATUSES, type TournamentStatus } from '../engine/tournament-policy.js';
import { TournamentConfigDto } from './tournament-config.dto.js';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const emptyToNull = ({ value }: { value: unknown }) =>
  typeof value === 'string' && value.trim() === '' ? null : typeof value === 'string' ? value.trim() : value;

// ─────────────── Sedes / Establecimientos ───────────────

export class VenueDto {
  @ApiProperty({ example: 'sede-1' })
  @IsString({ message: 'El id de la sede debe ser texto' })
  @MaxLength(40, { message: 'El id de la sede puede tener como máximo 40 caracteres' })
  id: string;

  @ApiProperty({ example: 'Club Billares El Diamante' })
  @Transform(trim)
  @IsString({ message: 'El nombre de la sede debe ser texto' })
  @MinLength(2, { message: 'El nombre de la sede debe tener al menos 2 caracteres' })
  @MaxLength(120, { message: 'El nombre de la sede puede tener como máximo 120 caracteres' })
  name: string;

  @ApiPropertyOptional({ example: 'Bogotá', nullable: true })
  @IsOptional()
  @Transform(emptyToNull)
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(120)
  city?: string | null;

  @ApiPropertyOptional({ example: 'Cra 15 # 72-10', nullable: true })
  @IsOptional()
  @Transform(emptyToNull)
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(200)
  address?: string | null;

  @ApiProperty({ example: 6, description: 'Número de mesas disponibles en este club' })
  @IsInt({ message: 'tableCount debe ser un número entero' })
  @Min(1, { message: 'tableCount debe ser al menos 1' })
  @Max(99, { message: 'tableCount no puede ser mayor a 99' })
  tableCount: number;

  @ApiPropertyOptional({ example: [1, 2, 3, 4, 5, 6], isArray: true, description: 'Números de mesa (1 a 99)' })
  @IsOptional()
  @IsArray({ message: 'tables debe ser una lista de números de mesa' })
  @ArrayMaxSize(99, { message: 'Una sede puede tener como máximo 99 mesas' })
  @IsInt({ each: true, message: 'Cada mesa debe ser un número entero' })
  @Min(1, { each: true, message: 'Las mesas se numeran desde 1' })
  @Max(99, { each: true, message: 'El número de mesa no puede ser mayor a 99' })
  tables?: number[];
}

// ─────────────── Torneo ───────────────

export class CreateTournamentDto {
  @ApiProperty({ example: 'Abierto de Bogotá 2026' })
  @Transform(trim)
  @IsString({ message: 'name debe ser texto' })
  @MinLength(3, { message: 'El nombre debe tener al menos 3 caracteres' })
  @MaxLength(120, { message: 'El nombre puede tener como máximo 120 caracteres' })
  name: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(emptyToNull)
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(2000, { message: 'La descripción puede tener como máximo 2000 caracteres' })
  description?: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'Club Los Andes' })
  @IsOptional()
  @Transform(emptyToNull)
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(120, { message: 'La sede puede tener como máximo 120 caracteres' })
  venue?: string | null;

  @ApiPropertyOptional({ type: [VenueDto], nullable: true, description: 'Sedes / clubes con sus mesas (máx. 20, nombres únicos)' })
  @IsOptional()
  @IsArray({ message: 'venues debe ser una lista de sedes' })
  @ArrayMaxSize(20, { message: 'Puede haber como máximo 20 sedes' })
  @ValidateNested({ each: true })
  @Type(() => VenueDto)
  venues?: VenueDto[] | null;

  @ApiProperty({ example: '2026-12-05', description: 'Fecha de inicio (AAAA-MM-DD)' })
  @IsDateString({ strict: true }, { message: 'startDate debe ser una fecha (AAAA-MM-DD)' })
  startDate: string;

  @ApiPropertyOptional({ example: '2026-12-09', nullable: true })
  @IsOptional()
  @Transform(emptyToNull)
  @ValidateIf((_, v) => v !== null)
  @IsDateString({ strict: true }, { message: 'endDate debe ser una fecha (AAAA-MM-DD)' })
  endDate?: string | null;

  @ApiProperty({ type: TournamentConfigDto })
  @ValidateNested()
  @Type(() => TournamentConfigDto)
  config: TournamentConfigDto;
}

export class UpdateTournamentDto extends PartialType(CreateTournamentDto) {}

export class ValidateConfigDto {
  @ApiProperty({ type: TournamentConfigDto })
  @ValidateNested()
  @Type(() => TournamentConfigDto)
  config: TournamentConfigDto;

  @ApiPropertyOptional({ description: 'Cantidad de jugadores para validar tamaños de grupos, cupos, etc.' })
  @IsOptional()
  @IsInt({ message: 'playerCount debe ser un número entero' })
  @Min(0)
  @Max(256)
  playerCount?: number;
}

export class ChangeStatusDto {
  @ApiProperty({ enum: TOURNAMENT_STATUSES })
  @IsIn(TOURNAMENT_STATUSES, { message: `status debe ser uno de: ${TOURNAMENT_STATUSES.join(', ')}` })
  status: TournamentStatus;
}

export class TournamentsQueryDto {
  @ApiPropertyOptional({ enum: ['PROGRAMADO', 'EN_CURSO', 'FINALIZADO'] })
  @IsOptional()
  @IsIn(['PROGRAMADO', 'EN_CURSO', 'FINALIZADO'], { message: 'status debe ser PROGRAMADO, EN_CURSO o FINALIZADO' })
  status?: Exclude<TournamentStatus, 'BORRADOR'>;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ default: 12, maximum: 50 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;
}

export class AdminTournamentsQueryDto extends PickType(TournamentsQueryDto, ['page', 'limit']) {
  @ApiPropertyOptional({ enum: TOURNAMENT_STATUSES })
  @IsOptional()
  @IsIn(TOURNAMENT_STATUSES, { message: `status debe ser uno de: ${TOURNAMENT_STATUSES.join(', ')}` })
  status?: TournamentStatus;
}

// ─────────────── Inscripciones ───────────────

const seedRules = [
  IsOptional(),
  ValidateIf((_: unknown, v: unknown) => v !== null),
  IsInt({ message: 'seed debe ser un número entero' }),
  Min(1, { message: 'seed debe ser 1 o mayor' }),
  Max(256, { message: 'seed puede ser como máximo 256' }),
];
const targetPointsRules = [
  IsOptional(),
  ValidateIf((_: unknown, v: unknown) => v !== null),
  IsInt({ message: 'targetPoints debe ser un número entero' }),
  Min(1, { message: 'targetPoints debe ser 1 o mayor' }),
  Max(200, { message: 'targetPoints puede ser como máximo 200' }),
];
const apply = (...decorators: PropertyDecorator[]): PropertyDecorator => (target, key) =>
  decorators.forEach((d) => d(target, key));

const shiftIdRules = [
  IsOptional(),
  ValidateIf((_: unknown, v: unknown) => v !== null),
  IsInt({ message: 'El turno debe ser un número entero' }),
  Min(1, { message: 'El turno no es válido' }),
];

export class EnrollPlayerDto {
  @ApiProperty() @IsInt({ message: 'playerId debe ser un número entero' }) @Min(1) playerId: number;

  @ApiPropertyOptional({ nullable: true, description: 'Cabeza de serie (1 = mejor sembrado)' })
  @apply(...seedRules)
  seed?: number | null;

  @ApiPropertyOptional({ nullable: true, description: 'Hándicap: distancia propia (solo si el torneo usa hándicap)' })
  @apply(...targetPointsRules)
  targetPoints?: number | null;

  @ApiPropertyOptional({ nullable: true, description: 'Turno de grupos (obligatorio si el torneo tiene turnos)' })
  @apply(...shiftIdRules)
  shiftId?: number | null;
}

export class UpdateEnrollmentDto {
  @ApiPropertyOptional({ nullable: true }) @apply(...seedRules) seed?: number | null;
  @ApiPropertyOptional({ nullable: true }) @apply(...targetPointsRules) targetPoints?: number | null;
  @ApiPropertyOptional({ nullable: true, description: 'Cambiar de turno (solo entre turnos sin sortear)' })
  @apply(...shiftIdRules)
  shiftId?: number | null;
}

// ─────────────── Grupos ───────────────

export class MovePlayerDto {
  @ApiProperty({ description: 'Inscripción (TournamentPlayer.id) a mover' })
  @IsInt()
  @Min(1)
  enrollmentId: number;

  @ApiProperty({ description: 'Grupo destino' }) @IsInt() @Min(1) toGroupId: number;
}

export class SwapPlayersDto {
  @ApiProperty() @IsInt() @Min(1) enrollmentIdA: number;
  @ApiProperty() @IsInt() @Min(1) enrollmentIdB: number;
}
