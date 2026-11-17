import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsEmail, IsOptional, MaxLength } from 'class-validator';
import { Role } from '../../generated/prisma/client.js';

// ─────────────── Entrada ───────────────

export class CreateAdminDto {
  @ApiProperty({ example: 'admin.club@example.com' })
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsEmail({}, { message: 'email debe ser un correo válido' })
  @MaxLength(254, { message: 'email es demasiado largo' })
  email: string;
}

export class ListAdminsQueryDto {
  @ApiPropertyOptional({ description: 'Filtrar por activos (true) o inactivos (false)' })
  @IsOptional()
  @Transform(({ value }) => (value === 'true' ? true : value === 'false' ? false : value))
  @IsBoolean({ message: 'active debe ser true o false' })
  active?: boolean;
}

// ─────────────── Salida ───────────────

export class AdminDto {
  @ApiProperty() id: number;
  @ApiProperty() email: string;
  @ApiProperty({ enum: Role, enumName: 'Role' }) role: Role;
  @ApiProperty() isActive: boolean;
  @ApiProperty() mustChangePassword: boolean;
  @ApiProperty() createdAt: Date;
  @ApiProperty() updatedAt: Date;
}

export class TemporaryPasswordDto {
  @ApiProperty({
    description:
      'Contraseña temporal. Se muestra UNA sola vez: entrégala al usuario, que deberá cambiarla al iniciar sesión.',
  })
  temporaryPassword: string;
}

export class CreatedAdminDto extends AdminDto {
  @ApiProperty({ description: 'Se muestra UNA sola vez' })
  temporaryPassword: string;
}
