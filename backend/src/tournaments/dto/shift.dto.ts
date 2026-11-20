import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

/** Mesas de una sede del torneo que se usan en el turno. */
export class ShiftTablesDto {
  @ApiProperty({ example: 'sede-1', description: 'Id de la sede (Tournament.venues[].id)' })
  @IsString({ message: 'La sede del turno no es válida' })
  @MaxLength(40, { message: 'La sede del turno no es válida' })
  venueId: string;

  @ApiProperty({ example: [1, 2, 3], isArray: true, description: 'Números de mesa de esa sede' })
  @IsArray({ message: 'Las mesas deben ser una lista de números' })
  @ArrayMaxSize(99, { message: 'Una sede puede tener como máximo 99 mesas' })
  @IsInt({ each: true, message: 'Cada mesa debe ser un número entero' })
  @Min(1, { each: true, message: 'Las mesas se numeran desde 1' })
  @Max(99, { each: true, message: 'Las mesas llegan hasta la 99' })
  tables: number[];
}

export class CreateShiftDto {
  @ApiProperty({ example: '2026-11-20T19:00:00.000Z', description: 'Día y hora del turno (ISO 8601)' })
  @IsDateString({}, { message: 'La fecha y hora del turno no son válidas' })
  startsAt: string;

  @ApiProperty({ type: [ShiftTablesDto], description: 'Mesas del turno por sede (puede ir vacío si el torneo no tiene sedes)' })
  @IsArray({ message: 'Las mesas del turno deben ser una lista' })
  @ArrayMaxSize(20, { message: 'Un turno puede usar como máximo 20 sedes' })
  @ValidateNested({ each: true })
  @Type(() => ShiftTablesDto)
  tables: ShiftTablesDto[];
}

export class UpdateShiftDto {
  @ApiPropertyOptional({ example: '2026-11-20T19:00:00.000Z' })
  @IsOptional()
  @IsDateString({}, { message: 'La fecha y hora del turno no son válidas' })
  startsAt?: string;

  @ApiPropertyOptional({ type: [ShiftTablesDto] })
  @IsOptional()
  @IsArray({ message: 'Las mesas del turno deben ser una lista' })
  @ArrayMaxSize(20, { message: 'Un turno puede usar como máximo 20 sedes' })
  @ValidateNested({ each: true })
  @Type(() => ShiftTablesDto)
  tables?: ShiftTablesDto[];
}

export class DrawShiftDto {
  @ApiPropertyOptional({
    description: 'Volver a sortear con la misma cantidad de grupos (no cambia la numeración de los demás turnos)',
  })
  @IsOptional()
  @IsBoolean({ message: 'keepGroupCount debe ser verdadero o falso' })
  keepGroupCount?: boolean;
}
