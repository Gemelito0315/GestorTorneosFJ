import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsNotEmpty,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { Role } from '../../generated/prisma/client.js';
import {
  PASSWORD_MAX_BYTES,
  PASSWORD_MIN_LENGTH,
  PASSWORD_PATTERN,
  PASSWORD_RULES_MESSAGE,
} from '../../common/utils/password.js';

const toLowerTrim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

// ─────────────── Entrada ───────────────

export class LoginDto {
  @ApiProperty({ example: 'superadmin@example.com' })
  @Transform(toLowerTrim)
  @IsEmail({}, { message: 'email debe ser un correo válido' })
  email: string;

  @ApiProperty({ example: '••••••••••' })
  @IsString({ message: 'password debe ser texto' })
  @IsNotEmpty({ message: 'password es obligatoria' })
  @MaxLength(200, { message: 'password es demasiado larga' })
  password: string;
}

export class ChangePasswordDto {
  @ApiProperty({ description: 'Contraseña actual (o la temporal)' })
  @IsString({ message: 'currentPassword debe ser texto' })
  @IsNotEmpty({ message: 'currentPassword es obligatoria' })
  @MaxLength(200, { message: 'currentPassword es demasiado larga' })
  currentPassword: string;

  @ApiProperty({
    description: PASSWORD_RULES_MESSAGE,
    minLength: PASSWORD_MIN_LENGTH,
    maxLength: PASSWORD_MAX_BYTES,
    example: 'NuevaClave2026',
  })
  @IsString({ message: 'newPassword debe ser texto' })
  @MinLength(PASSWORD_MIN_LENGTH, {
    message: `newPassword debe tener al menos ${PASSWORD_MIN_LENGTH} caracteres`,
  })
  @MaxLength(PASSWORD_MAX_BYTES, {
    message: `newPassword debe tener como máximo ${PASSWORD_MAX_BYTES} caracteres`,
  })
  @Matches(PASSWORD_PATTERN, {
    message: 'newPassword debe incluir al menos una mayúscula, una minúscula y un número',
  })
  newPassword: string;
}

// ─────────────── Salida (documentación Swagger) ───────────────

export class AuthUserDto {
  @ApiProperty() id: number;
  @ApiProperty() email: string;
  @ApiProperty({ enum: Role, enumName: 'Role' }) role: Role;
  @ApiProperty() mustChangePassword: boolean;
  @ApiProperty({ type: Number, nullable: true }) playerId: number | null;
}

export class LoginResponseDto {
  @ApiProperty({ description: 'JWT para el header Authorization: Bearer <token>' })
  accessToken: string;

  @ApiProperty({ description: 'Duración del token, p. ej. "8h"' })
  expiresIn: string;

  @ApiProperty({ type: AuthUserDto })
  user: AuthUserDto;
}
