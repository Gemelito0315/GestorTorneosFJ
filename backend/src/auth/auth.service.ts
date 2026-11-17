import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import bcrypt from 'bcryptjs';
import { ErrorCode } from '../common/errors/error-codes.js';
import {
  BCRYPT_ROUNDS,
  PASSWORD_MAX_BYTES,
  PASSWORD_RULES_MESSAGE,
} from '../common/utils/password.js';
import type { Env } from '../config/env.validation.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AUTH_USER_SELECT, type AuthUser, type JwtPayload } from './auth.types.js';
import type { ChangePasswordDto, LoginDto, LoginResponseDto } from './dto/auth.dto.js';

/**
 * Hash bcrypt de un valor aleatorio. Se compara contra él cuando el email no existe,
 * para que la respuesta tarde lo mismo y no revele qué emails están registrados.
 */
const DUMMY_HASH = '$2b$12$5drFHhMW1a4xOS9cKzIAr.3jwmjrs632P2tpAlfKiyraciO9kbr5a';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  async login({ email, password }: LoginDto): Promise<LoginResponseDto> {
    const user = await this.prisma.user.findUnique({
      where: { email: email.trim().toLowerCase() },
      select: { ...AUTH_USER_SELECT, passwordHash: true, isActive: true },
    });

    const passwordOk = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !passwordOk) {
      throw new UnauthorizedException({
        code: ErrorCode.INVALID_CREDENTIALS,
        message: 'Credenciales inválidas',
      });
    }

    // Solo se informa "desactivado" a quien ya demostró conocer la contraseña
    if (!user.isActive) {
      throw new ForbiddenException({
        code: ErrorCode.USER_INACTIVE,
        message: 'Usuario desactivado. Contacta con un administrador.',
      });
    }

    const { passwordHash: _hash, isActive: _active, ...authUser } = user;
    return this.buildSession(authUser);
  }

  async changePassword(
    userId: number,
    { currentPassword, newPassword }: ChangePasswordDto,
  ): Promise<LoginResponseDto> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { passwordHash: true },
    });
    if (!user) throw new NotFoundException();

    if (!(await bcrypt.compare(currentPassword, user.passwordHash))) {
      throw new BadRequestException({
        code: ErrorCode.INVALID_CURRENT_PASSWORD,
        message: 'La contraseña actual no es correcta',
      });
    }
    if (Buffer.byteLength(newPassword, 'utf8') > PASSWORD_MAX_BYTES) {
      throw new BadRequestException({
        code: ErrorCode.WEAK_PASSWORD,
        message: PASSWORD_RULES_MESSAGE,
      });
    }
    if (await bcrypt.compare(newPassword, user.passwordHash)) {
      throw new BadRequestException({
        code: ErrorCode.PASSWORD_REUSED,
        message: 'La nueva contraseña debe ser distinta de la actual',
      });
    }

    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: {
        passwordHash: await bcrypt.hash(newPassword, BCRYPT_ROUNDS),
        mustChangePassword: false,
        passwordChangedAt: new Date(), // invalida los tokens anteriores
      },
      select: AUTH_USER_SELECT,
    });
    return this.buildSession(updated);
  }

  async me(userId: number): Promise<AuthUser> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: AUTH_USER_SELECT,
    });
    if (!user) throw new NotFoundException();
    return user;
  }

  private async buildSession(user: AuthUser): Promise<LoginResponseDto> {
    const payload: JwtPayload = { sub: user.id, role: user.role };
    return {
      accessToken: await this.jwt.signAsync(payload),
      expiresIn: this.config.get('JWT_EXPIRES_IN', { infer: true }),
      user,
    };
  }
}
