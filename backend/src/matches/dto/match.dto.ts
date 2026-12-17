import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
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

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const emptyToNull = ({ value }: { value: unknown }) =>
  value === '' || (typeof value === 'string' && value.trim() === '') ? null : value;

const count = (field: string) => [
  Type(() => Number),
  IsInt({ message: `${field} debe ser un número entero` }),
  Min(0, { message: `${field} no puede ser negativo` }),
  Max(9999, { message: `${field} es demasiado grande` }),
];
const apply = (...decorators: PropertyDecorator[]): PropertyDecorator => (target, key) => {
  for (const d of decorators) d(target, key);
};

export class ScheduleMatchDto {
  @ApiPropertyOptional({ nullable: true, example: '2026-11-20T19:30:00-05:00', description: 'Fecha y hora (ISO). null = sin programar' })
  @IsOptional()
  @Transform(emptyToNull)
  @ValidateIf((_, v) => v !== null)
  @IsDateString({}, { message: 'scheduledAt debe ser una fecha y hora válida' })
  scheduledAt?: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'Club El Diamante', description: 'Nombre de la sede / club' })
  @IsOptional()
  @Transform(emptyToNull)
  @ValidateIf((_, v) => v !== null)
  @IsString({ message: 'venueName debe ser texto' })
  @MaxLength(120, { message: 'El nombre de la sede puede tener como máximo 120 caracteres' })
  venueName?: string | null;

  @ApiPropertyOptional({ nullable: true, example: 3 })
  @IsOptional()
  @Transform(emptyToNull)
  @ValidateIf((_, v) => v !== null)
  @Type(() => Number)
  @IsInt({ message: 'La mesa debe ser un número entero' })
  @Min(1, { message: 'La mesa debe ser 1 o más' })
  @Max(999, { message: 'La mesa debe ser como máximo 999' })
  tableNumber?: number | null;
}

export class MatchStatusDto {
  @ApiProperty({ enum: ['EN_JUEGO', 'PENDIENTE'] })
  @IsIn(['EN_JUEGO', 'PENDIENTE'], { message: 'status debe ser EN_JUEGO o PENDIENTE' })
  status: 'EN_JUEGO' | 'PENDIENTE';
}

export class MatchResultDto {
  @ApiProperty({ example: 30, description: 'Carambolas reales del jugador A (sin la ventaja del hándicap)' })
  @apply(...count('caromsA'))
  caromsA: number;

  @ApiProperty({ example: 24 })
  @apply(...count('caromsB'))
  caromsB: number;

  @ApiProperty({ enum: ['A', 'B'], description: 'Quién salió con la bola blanca (lo define el arrime y lo anota el juez)' })
  @IsIn(['A', 'B'], { message: 'Indica quién salió con la bola blanca (A o B)' })
  breakSide: 'A' | 'B';

  @ApiProperty({ example: 41, description: 'Entradas del jugador A' })
  @apply(...count('inningsA'))
  inningsA: number;

  @ApiProperty({ example: 40, description: 'Entradas del jugador B (sin contrasalida, la amarilla puede tener una menos)' })
  @apply(...count('inningsB'))
  inningsB: number;

  @ApiProperty({ example: 6 })
  @apply(...count('highRunA'))
  highRunA: number;

  @ApiProperty({ example: 4 })
  @apply(...count('highRunB'))
  highRunB: number;

  @ApiPropertyOptional({ nullable: true, example: 12, description: 'Entrada en que A hizo su mayor serie (obligatoria si la serie es mayor que 0)' })
  @IsOptional()
  @Transform(emptyToNull)
  @ValidateIf((_, v) => v !== null)
  @apply(...count('highRunInningA'))
  highRunInningA?: number | null;

  @ApiPropertyOptional({ nullable: true, example: 7 })
  @IsOptional()
  @Transform(emptyToNull)
  @ValidateIf((_, v) => v !== null)
  @apply(...count('highRunInningB'))
  highRunInningB?: number | null;

  @ApiPropertyOptional({ nullable: true, description: 'Tiros de desempate (solo si terminan igualados y la fase no admite empate)' })
  @IsOptional()
  @Transform(emptyToNull)
  @ValidateIf((_, v) => v !== null)
  @apply(...count('tiebreakA'))
  tiebreakA?: number | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(emptyToNull)
  @ValidateIf((_, v) => v !== null)
  @apply(...count('tiebreakB'))
  tiebreakB?: number | null;

  @ApiPropertyOptional({ description: 'updatedAt de la partida que vio el admin (evita pisar cambios de otro admin)' })
  @IsOptional()
  @IsDateString({}, { message: 'expectedUpdatedAt debe ser una fecha válida' })
  expectedUpdatedAt?: string;
}

export class MatchSetInputDto {
  @ApiProperty({ example: 1, description: 'Número del set (1, 2, 3...)' })
  @Type(() => Number)
  @IsInt({ message: 'setNumber debe ser un número entero' })
  @Min(1, { message: 'setNumber debe ser 1 o mayor' })
  @Max(20, { message: 'setNumber es demasiado grande' })
  setNumber: number;

  @ApiProperty({ enum: ['A', 'B'] })
  @IsIn(['A', 'B'], { message: 'Indica quién salió con la bola blanca en este set (A o B)' })
  breakSide: 'A' | 'B';

  @ApiProperty({ example: 15 })
  @apply(...count('caromsA'))
  caromsA: number;

  @ApiProperty({ example: 10 })
  @apply(...count('caromsB'))
  caromsB: number;

  @ApiProperty({ example: 12 })
  @apply(...count('inningsA'))
  inningsA: number;

  @ApiProperty({ example: 11 })
  @apply(...count('inningsB'))
  inningsB: number;

  @ApiProperty({ example: 4 })
  @apply(...count('highRunA'))
  highRunA: number;

  @ApiProperty({ example: 3 })
  @apply(...count('highRunB'))
  highRunB: number;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(emptyToNull)
  @ValidateIf((_, v) => v !== null)
  @apply(...count('highRunInningA'))
  highRunInningA?: number | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(emptyToNull)
  @ValidateIf((_, v) => v !== null)
  @apply(...count('highRunInningB'))
  highRunInningB?: number | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(emptyToNull)
  @ValidateIf((_, v) => v !== null)
  @apply(...count('tiebreakA'))
  tiebreakA?: number | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(emptyToNull)
  @ValidateIf((_, v) => v !== null)
  @apply(...count('tiebreakB'))
  tiebreakB?: number | null;
}

export class SaveSetMatchDto {
  @ApiProperty({ type: [MatchSetInputDto] })
  @IsArray({ message: 'sets debe ser una lista de sets' })
  @ArrayMinSize(1, { message: 'Registra al menos un set' })
  @ArrayMaxSize(20, { message: 'Demasiados sets' })
  @ValidateNested({ each: true })
  @Type(() => MatchSetInputDto)
  sets: MatchSetInputDto[];

  @ApiPropertyOptional({ enum: ['EXTRA_SET', 'PENALTIES', 'DRAW'], nullable: true })
  @IsOptional()
  @Transform(emptyToNull)
  @ValidateIf((_, v) => v !== null)
  @IsIn(['EXTRA_SET', 'PENALTIES', 'DRAW'], { message: 'setTiebreakAction debe ser EXTRA_SET, PENALTIES o DRAW' })
  setTiebreakAction?: 'EXTRA_SET' | 'PENALTIES' | 'DRAW' | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(emptyToNull)
  @ValidateIf((_, v) => v !== null)
  @apply(...count('tiebreakA'))
  tiebreakA?: number | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(emptyToNull)
  @ValidateIf((_, v) => v !== null)
  @apply(...count('tiebreakB'))
  tiebreakB?: number | null;

  @ApiPropertyOptional({ description: 'true para guardar sets parciales mientras la partida sigue EN_JUEGO' })
  @IsOptional()
  @IsBoolean({ message: 'allowPartial debe ser true o false' })
  allowPartial?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString({}, { message: 'expectedUpdatedAt debe ser una fecha válida' })
  expectedUpdatedAt?: string;
}

export class WalkoverDto {
  @ApiProperty({ enum: ['A', 'B'], description: 'Lado que gana por W.O.' })
  @IsIn(['A', 'B'], { message: 'winnerSide debe ser A o B' })
  winnerSide: 'A' | 'B';

  @ApiPropertyOptional({ example: 'No se presentó' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(200, { message: 'La nota puede tener como máximo 200 caracteres' })
  note?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString({}, { message: 'expectedUpdatedAt debe ser una fecha válida' })
  expectedUpdatedAt?: string;
}

export class AnnulResultDto {
  @ApiPropertyOptional({ example: 'Se cargó al revés' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(200, { message: 'La nota puede tener como máximo 200 caracteres' })
  note?: string;
}

export class RetirePlayerDto {
  @ApiProperty({ example: 'Lesión en la muñeca' })
  @Transform(trim)
  @IsString({ message: 'reason debe ser texto' })
  @MinLength(3, { message: 'Escribe el motivo del retiro (al menos 3 caracteres)' })
  @MaxLength(200, { message: 'El motivo puede tener como máximo 200 caracteres' })
  reason: string;
}

export class ResolveTieDto {
  @ApiProperty()
  @Type(() => Number)
  @IsInt({ message: 'phaseId debe ser un número entero' })
  phaseId: number;

  @ApiPropertyOptional({ nullable: true, description: 'null = empate entre jugadores de distintos grupos' })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @Type(() => Number)
  @IsInt({ message: 'groupId debe ser un número entero' })
  groupId: number | null = null;

  @ApiProperty({ type: [Number], description: 'Orden final (ids de jugador), del mejor al peor' })
  @IsArray({ message: 'playerIds debe ser una lista' })
  @ArrayMinSize(2, { message: 'Un empate tiene al menos 2 jugadores' })
  @Type(() => Number)
  @IsInt({ each: true, message: 'playerIds debe tener ids enteros' })
  playerIds: number[];

  @ApiProperty({ example: 'Sorteo con moneda frente a ambos jugadores' })
  @Transform(trim)
  @IsString({ message: 'note debe ser texto' })
  @MinLength(3, { message: 'Explica cómo se resolvió (sorteo, partida extra…)' })
  @MaxLength(300, { message: 'La nota puede tener como máximo 300 caracteres' })
  note: string;
}
