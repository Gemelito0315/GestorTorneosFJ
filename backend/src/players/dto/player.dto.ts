import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { PLAYER_CATEGORIES, type PlayerCategory } from '../../tournaments/engine/categories.js';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
/** En multipart los campos vacíos llegan como "": se tratan como "no enviado". */
const emptyToUndefined = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const v = value.trim().toLowerCase();
  return v === '' ? undefined : v;
};
/** Multipart: "" = quitar la categoría (null); si no, el valor tal cual. */
const emptyToNull = ({ value }: { value: unknown }) => (value === '' || value === 'null' ? null : value);
const categoryMessage = `La categoría debe ser una de: ${PLAYER_CATEGORIES.join(', ')}`;
const toBoolean = ({ value }: { value: unknown }) =>
  value === 'true' || value === true ? true : value === 'false' || value === false ? false : value;

// ─────────────── Entrada ───────────────

export class CreatePlayerDto {
  @ApiProperty({ example: 'José Pérez' })
  @Transform(trim)
  @IsString({ message: 'name debe ser texto' })
  @MinLength(2, { message: 'El nombre debe tener al menos 2 caracteres' })
  @MaxLength(100, { message: 'El nombre puede tener como máximo 100 caracteres' })
  name: string;

  @ApiProperty({ example: 'Bogotá', description: 'Ciudad por la que juega' })
  @Transform(trim)
  @IsString({ message: 'city debe ser texto' })
  @MinLength(2, { message: 'La ciudad debe tener al menos 2 caracteres' })
  @MaxLength(80, { message: 'La ciudad puede tener como máximo 80 caracteres' })
  city: string;

  @ApiPropertyOptional({
    example: 'jose.perez@example.com',
    description: 'Si se envía, se crea su cuenta de jugador con contraseña temporal',
  })
  @IsOptional()
  @Transform(emptyToUndefined)
  @IsEmail({}, { message: 'email debe ser un correo válido' })
  @MaxLength(254, { message: 'email es demasiado largo' })
  email?: string;

  @ApiPropertyOptional({ enum: PLAYER_CATEGORIES, nullable: true, description: 'Categoría del jugador' })
  @IsOptional()
  @Transform(emptyToNull)
  @ValidateIf((_: unknown, v: unknown) => v !== null)
  @IsIn(PLAYER_CATEGORIES, { message: categoryMessage })
  category?: PlayerCategory | null;
}

export class UpdatePlayerDto {
  @ApiPropertyOptional({ example: 'José Pérez' })
  @IsOptional()
  @Transform(trim)
  @IsString({ message: 'name debe ser texto' })
  @MinLength(2, { message: 'El nombre debe tener al menos 2 caracteres' })
  @MaxLength(100, { message: 'El nombre puede tener como máximo 100 caracteres' })
  name?: string;

  @ApiPropertyOptional({ example: 'Bogotá' })
  @IsOptional()
  @Transform(trim)
  @IsString({ message: 'city debe ser texto' })
  @MinLength(2, { message: 'La ciudad debe tener al menos 2 caracteres' })
  @MaxLength(80, { message: 'La ciudad puede tener como máximo 80 caracteres' })
  city?: string;

  @ApiPropertyOptional({ enum: PLAYER_CATEGORIES, nullable: true, description: 'Categoría del jugador' })
  @IsOptional()
  @Transform(emptyToNull)
  @ValidateIf((_: unknown, v: unknown) => v !== null)
  @IsIn(PLAYER_CATEGORIES, { message: categoryMessage })
  category?: PlayerCategory | null;

  @ApiPropertyOptional({ description: '"true" para quitar la foto actual' })
  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean({ message: 'removePhoto debe ser true o false' })
  removePhoto?: boolean;
}

export class CreateAccountDto {
  @ApiProperty({ example: 'jose.perez@example.com' })
  @Transform(emptyToUndefined)
  @IsEmail({}, { message: 'email debe ser un correo válido' })
  @MaxLength(254, { message: 'email es demasiado largo' })
  email: string;
}

export class PublicPlayersQueryDto {
  @ApiPropertyOptional({ description: 'Nombre (sin importar mayúsculas ni tildes)', example: 'jose' })
  @IsOptional()
  @IsString()
  @MaxLength(100, { message: 'La búsqueda es demasiado larga' })
  search?: string;

  @ApiPropertyOptional({ example: 'Bogotá' })
  @IsOptional()
  @IsString()
  @MaxLength(80, { message: 'La ciudad es demasiado larga' })
  city?: string;

  @ApiPropertyOptional({ enum: PLAYER_CATEGORIES })
  @IsOptional()
  @IsIn(PLAYER_CATEGORIES, { message: categoryMessage })
  category?: PlayerCategory;

  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'page debe ser un número entero' })
  @Min(1, { message: 'page debe ser 1 o mayor' })
  page?: number;

  @ApiPropertyOptional({ default: 12, minimum: 1, maximum: 50 })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'limit debe ser un número entero' })
  @Min(1, { message: 'limit debe ser 1 o mayor' })
  @Max(50, { message: 'limit puede ser como máximo 50' })
  limit?: number;
}

export class AdminPlayersQueryDto extends PublicPlayersQueryDto {
  @ApiPropertyOptional({ description: 'true = solo con cuenta; false = solo sin cuenta' })
  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean({ message: 'hasAccount debe ser true o false' })
  hasAccount?: boolean;
}

// ─────────────── Salida ───────────────

/** Perfil público: NUNCA incluye email ni datos de la cuenta. */
export class PublicPlayerDto {
  @ApiProperty() id: number;
  @ApiProperty() name: string;
  @ApiProperty() city: string;
  @ApiProperty({ enum: PLAYER_CATEGORIES, nullable: true }) category: PlayerCategory | null;
  @ApiProperty({ type: String, nullable: true, description: 'URL pública de la foto' })
  photoUrl: string | null;
}

export class PlayerAccountDto {
  @ApiProperty() userId: number;
  @ApiProperty() email: string;
  @ApiProperty() isActive: boolean;
  @ApiProperty() mustChangePassword: boolean;
}

export class AdminPlayerDto extends PublicPlayerDto {
  @ApiProperty({ type: PlayerAccountDto, nullable: true })
  account: PlayerAccountDto | null;
  @ApiProperty() createdAt: Date;
  @ApiProperty() updatedAt: Date;
}

export class PlayerWithPasswordDto {
  @ApiProperty({ type: AdminPlayerDto })
  player: AdminPlayerDto;

  @ApiPropertyOptional({ description: 'Solo si se creó la cuenta. Se muestra UNA sola vez.' })
  temporaryPassword?: string;
}

export class CityDto {
  @ApiProperty({ example: 'Bogotá' }) name: string;
  @ApiProperty({ example: 12, description: 'Jugadores de esa ciudad' }) count: number;
}

class PaginationMeta {
  @ApiProperty() total: number;
  @ApiProperty() page: number;
  @ApiProperty() limit: number;
  @ApiProperty() totalPages: number;
}

export class PublicPlayersPageDto extends PaginationMeta {
  @ApiProperty({ type: PublicPlayerDto, isArray: true }) items: PublicPlayerDto[];
}

export class AdminPlayersPageDto extends PaginationMeta {
  @ApiProperty({ type: AdminPlayerDto, isArray: true }) items: AdminPlayerDto[];
}

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}
