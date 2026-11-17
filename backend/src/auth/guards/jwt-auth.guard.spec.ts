import {
  ExecutionContext,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { ErrorCode } from '../../common/errors/error-codes.js';
import { Role } from '../../generated/prisma/client.js';
import type { PrismaService } from '../../prisma/prisma.service.js';
import { AllowPendingPasswordChange, Public } from '../decorators/auth.decorators.js';
import { JwtAuthGuard } from './jwt-auth.guard.js';

class TestController {
  @Public() publicRoute() {}
  protectedRoute() {}
  @AllowPendingPasswordChange() changePassword() {}
}

const jwt = new JwtService({ secret: 'secreto-de-pruebas-de-al-menos-32-caracteres' });

function contextFor(handler: keyof TestController, token?: string) {
  const request: Record<string, unknown> = {
    headers: token ? { authorization: `Bearer ${token}` } : {},
  };
  const context = {
    getHandler: () => TestController.prototype[handler],
    getClass: () => TestController,
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
  return { context, request };
}

function dbUser(overrides: Record<string, unknown> = {}) {
  return {
    id: 7,
    email: 'admin@example.com',
    role: Role.ADMIN,
    mustChangePassword: false,
    playerId: null,
    isActive: true,
    passwordChangedAt: null,
    ...overrides,
  };
}

async function errorCode(promise: Promise<unknown>) {
  const error = await promise.catch((e: unknown) => e);
  return {
    type: (error as object).constructor,
    code: (error as { getResponse(): { code: string } }).getResponse().code,
  };
}

describe('JwtAuthGuard', () => {
  const prisma = { user: { findUnique: vi.fn() } };
  const guard = new JwtAuthGuard(new Reflector(), jwt, prisma as unknown as PrismaService);
  const tokenFor = (iat?: number) =>
    jwt.signAsync({ sub: 7, role: Role.ADMIN, ...(iat ? { iat } : {}) });

  beforeEach(() => vi.resetAllMocks());

  it('deja pasar rutas @Public() sin token', async () => {
    const { context } = contextFor('publicRoute');
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
  });

  it('rechaza rutas protegidas sin token', async () => {
    const { context } = contextFor('protectedRoute');
    expect(await errorCode(guard.canActivate(context))).toEqual({
      type: UnauthorizedException,
      code: ErrorCode.UNAUTHORIZED,
    });
  });

  it('rechaza un token falsificado', async () => {
    const forged = await new JwtService({ secret: 'otro-secreto-distinto-de-32-caracteres!!' }).signAsync({ sub: 7 });
    const { context } = contextFor('protectedRoute', forged);
    expect((await errorCode(guard.canActivate(context))).code).toBe(ErrorCode.TOKEN_INVALID);
  });

  it('con token válido carga request.user sin datos sensibles', async () => {
    prisma.user.findUnique.mockResolvedValue(dbUser());
    const { context, request } = contextFor('protectedRoute', await tokenFor());

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request.user).toEqual({
      id: 7,
      email: 'admin@example.com',
      role: Role.ADMIN,
      mustChangePassword: false,
      playerId: null,
    });
  });

  it('un usuario desactivado pierde el acceso aunque su token no haya expirado', async () => {
    prisma.user.findUnique.mockResolvedValue(dbUser({ isActive: false }));
    const { context } = contextFor('protectedRoute', await tokenFor());
    expect((await errorCode(guard.canActivate(context))).code).toBe(ErrorCode.USER_INACTIVE);
  });

  it('rechaza tokens emitidos antes del último cambio de contraseña', async () => {
    const now = Math.floor(Date.now() / 1000);
    prisma.user.findUnique.mockResolvedValue(dbUser({ passwordChangedAt: new Date(now * 1000) }));

    const old = contextFor('protectedRoute', await tokenFor(now - 60));
    expect((await errorCode(guard.canActivate(old.context))).code).toBe(ErrorCode.TOKEN_INVALID);

    // El token emitido justo después del cambio sí vale
    const fresh = contextFor('protectedRoute', await tokenFor(now));
    await expect(guard.canActivate(fresh.context)).resolves.toBe(true);
  });

  describe('mustChangePassword = true', () => {
    beforeEach(() => {
      prisma.user.findUnique.mockResolvedValue(dbUser({ mustChangePassword: true }));
    });

    it('bloquea las rutas normales con PASSWORD_CHANGE_REQUIRED', async () => {
      const { context } = contextFor('protectedRoute', await tokenFor());
      expect(await errorCode(guard.canActivate(context))).toEqual({
        type: ForbiddenException,
        code: ErrorCode.PASSWORD_CHANGE_REQUIRED,
      });
    });

    it('permite las rutas marcadas con @AllowPendingPasswordChange()', async () => {
      const { context } = contextFor('changePassword', await tokenFor());
      await expect(guard.canActivate(context)).resolves.toBe(true);
    });
  });
});
