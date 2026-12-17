/**
 * DTOs del formato del torneo (Tournament.config): validan la FORMA.
 * La coherencia entre fases la valida validateTournamentConfig() (engine/config-validator.ts).
 */
import { ApiExtraModels, ApiProperty, ApiPropertyOptional, getSchemaPath } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  Equals,
  IsArray,
  IsBoolean,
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
import {
  AUTO_ENTRANTS,
  GROUP_SIZING_MODES,
  type GroupSizingMode,
  PAIRINGS,
  type Pairing,
  PHASE_TYPES,
  type PhaseType,
  SET_FORMAT_SIZES,
  SET_TIEBREAK_MODES,
  type SetTiebreakMode,
  TIEBREAKERS,
  type Tiebreaker,
} from '../engine/config.types.js';

const int = (min: number, max: number, field: string) => [
  IsInt({ message: `${field} debe ser un número entero` }),
  Min(min, { message: `${field} debe ser como mínimo ${min}` }),
  Max(max, { message: `${field} debe ser como máximo ${max}` }),
];
const apply = (...decorators: PropertyDecorator[]): PropertyDecorator => (target, key) =>
  decorators.forEach((d) => d(target, key));

export class PointsDto {
  @ApiProperty({ example: 2 }) @apply(...int(0, 10, 'points.win')) win: number;
  @ApiProperty({ example: 1 }) @apply(...int(0, 10, 'points.draw')) draw: number;
  @ApiProperty({ example: 0 }) @apply(...int(0, 10, 'points.loss')) loss: number;
}

export class PartialPointsDto {
  @ApiPropertyOptional() @IsOptional() @apply(...int(0, 10, 'points.win')) win?: number;
  @ApiPropertyOptional() @IsOptional() @apply(...int(0, 10, 'points.draw')) draw?: number;
  @ApiPropertyOptional() @IsOptional() @apply(...int(0, 10, 'points.loss')) loss?: number;
}

const tiebreakerRules = [
  IsArray({ message: 'tiebreakers debe ser una lista' }),
  ArrayMinSize(1, { message: 'Elige al menos un criterio de desempate' }),
  ArrayUnique({ message: 'Los criterios de desempate no se pueden repetir' }),
  IsIn(TIEBREAKERS, { each: true, message: `Criterio de desempate inválido. Opciones: ${TIEBREAKERS.join(', ')}` }),
];

export class RulesDto {
  @ApiProperty({ example: 30, description: 'Carambolas para ganar' })
  @apply(...int(1, 200, 'distance'))
  distance: number;

  @ApiProperty({ example: 50, nullable: true, type: Number, description: 'Límite de entradas (null = sin límite)' })
  @ValidateIf((_, v) => v !== null)
  @apply(...int(1, 200, 'inningsLimit'))
  inningsLimit: number | null;

  @ApiProperty() @IsBoolean({ message: 'allowDraws debe ser true o false' }) allowDraws: boolean;

  @ApiProperty({ type: PointsDto })
  @ValidateNested()
  @Type(() => PointsDto)
  points: PointsDto;

  @ApiProperty({ enum: TIEBREAKERS, isArray: true, example: ['POINTS', 'HEAD_TO_HEAD', 'GENERAL_AVERAGE'] })
  @apply(...tiebreakerRules)
  tiebreakers: Tiebreaker[];

  @ApiProperty({ description: 'Distancia propia por jugador (TournamentPlayer.targetPoints)' })
  @IsBoolean({ message: 'handicap debe ser true o false' })
  handicap: boolean;

  @ApiPropertyOptional({ description: 'Contrasalida: si la blanca llega, la amarilla tiene una última entrada para igualar. Sin valor: sí en grupos y liga, no en eliminación' })
  @IsOptional()
  @IsBoolean({ message: 'equalizingInning debe ser true o false' })
  equalizingInning?: boolean;

  @ApiPropertyOptional({ enum: SET_FORMAT_SIZES, description: '1 = partida única; 3 = al mejor de 3 sets (2 de 3); 5 = mejor de 5; 7 = mejor de 7' })
  @IsOptional()
  @IsIn(SET_FORMAT_SIZES, { message: `bestOfSets debe ser uno de: ${SET_FORMAT_SIZES.join(', ')}` })
  bestOfSets?: number;

  @ApiPropertyOptional({ enum: SET_TIEBREAK_MODES, description: 'Desempate en series por sets: CHOICE, EXTRA_SET, PENALTIES o DRAW' })
  @IsOptional()
  @IsIn(SET_TIEBREAK_MODES, { message: `setTiebreakMode inválido. Opciones: ${SET_TIEBREAK_MODES.join(', ')}` })
  setTiebreakMode?: SetTiebreakMode;
}

/** Lo que una fase puede sobrescribir (el hándicap es solo general). */
export class RulesOverrideDto {
  @ApiPropertyOptional() @IsOptional() @apply(...int(1, 200, 'distance')) distance?: number;

  @ApiPropertyOptional({ nullable: true, type: Number })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @apply(...int(1, 200, 'inningsLimit'))
  inningsLimit?: number | null;

  @ApiPropertyOptional() @IsOptional() @IsBoolean({ message: 'allowDraws debe ser true o false' }) allowDraws?: boolean;

  @ApiPropertyOptional({ type: PartialPointsDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => PartialPointsDto)
  points?: PartialPointsDto;

  @ApiPropertyOptional({ enum: TIEBREAKERS, isArray: true })
  @IsOptional()
  @apply(...tiebreakerRules)
  tiebreakers?: Tiebreaker[];

  @ApiPropertyOptional({ description: 'Contrasalida: si la blanca llega, la amarilla tiene una última entrada para igualar. Sin valor: sí en grupos y liga, no en eliminación' })
  @IsOptional()
  @IsBoolean({ message: 'equalizingInning debe ser true o false' })
  equalizingInning?: boolean;

  @ApiPropertyOptional({ enum: SET_FORMAT_SIZES, description: '1 = partida única; 3 = al mejor de 3; 5 = mejor de 5; 7 = mejor de 7' })
  @IsOptional()
  @IsIn(SET_FORMAT_SIZES, { message: `bestOfSets debe ser uno de: ${SET_FORMAT_SIZES.join(', ')}` })
  bestOfSets?: number;

  @ApiPropertyOptional({ enum: SET_TIEBREAK_MODES })
  @IsOptional()
  @IsIn(SET_TIEBREAK_MODES, { message: `setTiebreakMode inválido. Opciones: ${SET_TIEBREAK_MODES.join(', ')}` })
  setTiebreakMode?: SetTiebreakMode;
}

export class GroupSizingDto {
  @ApiProperty({ enum: GROUP_SIZING_MODES, description: 'GROUP_COUNT = cantidad de grupos; PLAYERS_PER_GROUP = jugadores por grupo' })
  @IsIn(GROUP_SIZING_MODES, { message: 'groups.mode debe ser GROUP_COUNT o PLAYERS_PER_GROUP' })
  mode: GroupSizingMode;

  @ApiProperty({ example: 4 }) @apply(...int(1, 64, 'groups.value')) value: number;
}

export class BestRankedDto {
  @ApiProperty({ example: 3, description: 'Posición de la que salen los "mejores" (p. ej. 3 = terceros)' })
  @apply(...int(2, 16, 'bestRanked.position'))
  position: number;

  @ApiProperty({ example: 2 }) @apply(...int(1, 32, 'bestRanked.count')) count: number;
}

export class PhaseDtoBase {
  @ApiProperty({ enum: PHASE_TYPES })
  @IsIn(PHASE_TYPES, { message: `type debe ser uno de: ${PHASE_TYPES.join(', ')}` })
  type: PhaseType;

  @ApiProperty({ example: 'Fase de grupos' })
  @IsString({ message: 'name debe ser texto' })
  @MinLength(2, { message: 'El nombre de la fase debe tener al menos 2 caracteres' })
  @MaxLength(60, { message: 'El nombre de la fase puede tener como máximo 60 caracteres' })
  name: string;

  @ApiPropertyOptional({ type: RulesOverrideDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => RulesOverrideDto)
  overrides?: RulesOverrideDto;
}

export class GroupsPhaseDto extends PhaseDtoBase {
  declare type: 'GRUPOS';

  @ApiProperty({ type: GroupSizingDto })
  @ValidateNested()
  @Type(() => GroupSizingDto)
  groups: GroupSizingDto;

  @ApiProperty({ enum: [1, 2], description: '1 = solo ida, 2 = ida y vuelta' })
  @IsIn([1, 2], { message: 'legs debe ser 1 (solo ida) o 2 (ida y vuelta)' })
  legs: 1 | 2;

  @ApiProperty({ example: 2 }) @apply(...int(0, 16, 'qualifiersPerGroup')) qualifiersPerGroup: number;

  @ApiPropertyOptional({ type: BestRankedDto, nullable: true })
  @IsOptional()
  @ValidateNested()
  @Type(() => BestRankedDto)
  bestRanked?: BestRankedDto | null;
}

export class LeaguePhaseDto extends PhaseDtoBase {
  declare type: 'TODOS_CONTRA_TODOS';

  @ApiProperty({ enum: [1, 2] })
  @IsIn([1, 2], { message: 'legs debe ser 1 (solo ida) o 2 (ida y vuelta)' })
  legs: 1 | 2;

  @ApiProperty({ example: 0, description: 'Cuántos pasan a la fase siguiente (0 si es la última)' })
  @apply(...int(0, 128, 'qualifiers'))
  qualifiers: number;
}

export class KnockoutPhaseDto extends PhaseDtoBase {
  declare type: 'ELIMINACION';

  @ApiPropertyOptional({
    example: 8,
    nullable: true,
    oneOf: [{ type: 'integer', minimum: 2, maximum: 256 }, { type: 'string', enum: [AUTO_ENTRANTS] }],
    description: 'Obligatorio si viene de otra fase. "AUTO" = entran los que clasifiquen (solo después de grupos, cruce RANKED)',
  })
  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== AUTO_ENTRANTS)
  @IsInt({ message: 'entrants debe ser un número entero o "AUTO" (los que clasifiquen)' })
  @Min(2, { message: 'entrants debe ser como mínimo 2' })
  @Max(256, { message: 'entrants debe ser como máximo 256' })
  entrants?: number | typeof AUTO_ENTRANTS | null;

  @ApiProperty({ enum: PAIRINGS, description: 'SEEDED (primera fase), GROUP_CROSS (1A-2B) o RANKED' })
  @IsIn(PAIRINGS, { message: `pairing debe ser uno de: ${PAIRINGS.join(', ')}` })
  pairing: Pairing;

  @ApiProperty() @IsBoolean({ message: 'thirdPlaceMatch debe ser true o false' }) thirdPlaceMatch: boolean;
}

@ApiExtraModels(GroupsPhaseDto, LeaguePhaseDto, KnockoutPhaseDto)
export class TournamentConfigDto {
  @ApiProperty({ example: 1 })
  @Equals(1, { message: 'version debe ser 1' })
  version: 1;

  @ApiProperty({ type: RulesDto })
  @ValidateNested()
  @Type(() => RulesDto)
  rules: RulesDto;

  @ApiProperty({
    type: 'array',
    items: { oneOf: [GroupsPhaseDto, LeaguePhaseDto, KnockoutPhaseDto].map((c) => ({ $ref: getSchemaPath(c) })) },
  })
  @IsArray({ message: 'phases debe ser una lista' })
  @ArrayMinSize(1, { message: 'El torneo necesita al menos una fase' })
  @ArrayMaxSize(4, { message: 'Como máximo 4 fases' })
  @ValidateNested({ each: true })
  @Type(() => PhaseDtoBase, {
    keepDiscriminatorProperty: true,
    discriminator: {
      property: 'type',
      subTypes: [
        { value: GroupsPhaseDto, name: 'GRUPOS' },
        { value: LeaguePhaseDto, name: 'TODOS_CONTRA_TODOS' },
        { value: KnockoutPhaseDto, name: 'ELIMINACION' },
      ],
    },
  })
  phases: (GroupsPhaseDto | LeaguePhaseDto | KnockoutPhaseDto)[];
}
