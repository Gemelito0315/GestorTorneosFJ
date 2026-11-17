import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { ErrorCode } from '../../common/errors/error-codes.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import {
  AUTH_USER_SELECT,
  type AuthenticatedRequest,
  type JwtPayload,
} from '../auth.types.js';
import {
  ALLOW_PENDING_PASSWORD_KEY,
  IS_PUBLIC_KEY,
} from '../decorators/auth.decorators.js';

/**
 * Guard GLOBAL: toda ruta requiere un JWT válido salvo las marcadas con @Public().
 *
 * En cada petición vuelve a leer el usuario de la base de datos para que:
 *  - un usuario desactivado pierda el acceso de inmediato;
 *  - los tokens emitidos antes del último cambio de contraseña dejen de servir;
 *  - mustChangePassword esté siempre actualizado.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets)) {
      return true;
    }

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = this.extractBearerToken(request);
    if (!token) {
      throw new UnauthorizedException({
        code: ErrorCode.UNAUTHORIZED,
        message: 'Debes iniciar sesión',
      });
    }

    let payload: JwtPayload;
    try {
      payload = await this.jwt.verifyAsync<JwtPayload>(token);
    } catch {
      throw this.invalidToken();
    }

    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      select: { ...AUTH_USER_SELECT, isActive: true, passwordChangedAt: true },
    });
    if (!user) throw this.invalidToken();

    if (!user.isActive) {
      throw new UnauthorizedException({
        code: ErrorCode.USER_INACTIVE,
        message: 'Usuario desactivado',
      });
    }

    // iat está en segundos: comparamos en segundos para no invalidar el token
    // que se emite justo después de cambiar la contraseña.
    if (
      user.passwordChangedAt &&
      (payload.iat ?? 0) < Math.floor(user.passwordChangedAt.getTime() / 1000)
    ) {
      throw this.invalidToken();
    }

    if (
      user.mustChangePassword &&
      !this.reflector.getAllAndOverride<boolean>(ALLOW_PENDING_PASSWORD_KEY, targets)
    ) {
      throw new ForbiddenException({
        code: ErrorCode.PASSWORD_CHANGE_REQUIRED,
        message: 'Debes cambiar tu contraseña antes de continuar',
      });
    }

    request.user = {
      id: user.id,
      email: user.email,
      role: user.role,
      mustChangePassword: user.mustChangePassword,
      playerId: user.playerId,
    };
    return true;
  }

  private extractBearerToken(request: AuthenticatedRequest): string | undefined {
    const [type, token] = request.headers.authorization?.split(' ') ?? [];
    return type?.toLowerCase() === 'bearer' && token ? token : undefined;
  }

  private invalidToken() {
    return new UnauthorizedException({
      code: ErrorCode.TOKEN_INVALID,
      message: 'Sesión inválida o expirada. Inicia sesión de nuevo.',
    });
  }
}
