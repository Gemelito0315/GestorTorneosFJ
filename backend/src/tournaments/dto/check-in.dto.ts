import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Min } from 'class-validator';

export const CHECK_IN_STATUSES = ['PENDIENTE', 'PRESENTE', 'AUSENTE'] as const;
export type CheckInStatus = (typeof CHECK_IN_STATUSES)[number];

const STATUS_MESSAGE = 'El estado del check-in debe ser PRESENTE, AUSENTE o PENDIENTE';

/** Marcar a un inscrito como presente, ausente o "sin confirmar" (deshacer). */
export class SetCheckInDto {
  @ApiProperty({ enum: CHECK_IN_STATUSES, example: 'PRESENTE' })
  @IsIn(CHECK_IN_STATUSES, { message: STATUS_MESSAGE })
  status: CheckInStatus;
}

/** Vista previa del cambio (GET con ?status=). */
export class CheckInPreviewQueryDto extends SetCheckInDto {}

/** Turno del check-in (obligatorio si el torneo tiene turnos; sin turnos se omite). */
export class CheckInShiftDto {
  @ApiPropertyOptional({ example: 3, description: 'Turno (obligatorio si el torneo tiene turnos)' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'El turno no es válido' })
  @Min(1, { message: 'El turno no es válido' })
  shiftId?: number;
}
