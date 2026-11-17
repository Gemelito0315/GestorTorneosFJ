import {
  BadRequestException,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import bcrypt from 'bcryptjs';
import { ErrorCode } from '../common/errors/error-codes.js';
import { Role } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { AuthService } from './auth.service.js';
import type { JwtPayload } from './auth.types.js';

const PASSWORD = 'ClaveActual2026';
// Coste bajo para que los tests sean rápidos
const PASSWORD_HASH = bcrypt.hashSync(PASSWORD, 4);

function makeUser(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    email: 'admin@example.com',
    role: Role.ADMIN,
    mustChangePassword: false,
    playerId: null,
    passwordHash: PASSWORD_HASH,
    isActive: true,
    ...overrides,
  };
}

async function expectApiError(
  promise: Promise<unknown>,
  type: new (...args: never[]) => Error,
  code: string,
) {
  const error = await promise.then(
    () => {
      throw new Error('Se esperaba un error');
    },
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(type);
  expect((error as { getResponse(): { code: string } }).getResponse().code).toBe(code);
}

describe('AuthService', () => {
  let service: AuthService;
  let jwt: JwtService;
  const prisma = {
    user: { findUnique: vi.fn(), update: vi.fn() },
  };

  beforeEach(() => {
    vi.resetAllMocks();
    jwt = new JwtService({ secret: 'secreto-de-pruebas-de-al-menos-32-caracteres' });
    const config = { get: vi.fn().mockReturnValue('8h') } as unknown as ConfigService<
      never,
      true
    >;
    service = new AuthService(prisma as unknown as PrismaService, jwt, config as never);
  });

  describe('login', () => {
    it('devuelve un token válido y los datos básicos del usuario', async () => {
      prisma.user.findUnique.mockResolvedValue(makeUser());

      const result = await service.login({ email: 'Admin@Example.com ', password: PASSWORD });

      expect(prisma.user.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({ where: { email: 'admin@example.com' } }),
      );
      expect(result.user).toEqual({
        id: 1,
        email: 'admin@example.com',
        role: Role.ADMIN,
        mustChangePassword: false,
        playerId: null,
      });
      expect(result.user).not.toHaveProperty('passwordHash');
      expect(result.expiresIn).toBe('8h');

      const payload = await jwt.verifyAsync<JwtPayload>(result.accessToken);
      expect(payload).toMatchObject({ sub: 1, role: Role.ADMIN });
    });

    it('rechaza una contraseña incorrecta', async () => {
      prisma.user.findUnique.mockResolvedValue(makeUser());
      await expectApiError(
        service.login({ email: 'admin@example.com', password: 'otra' }),
        UnauthorizedException,
        ErrorCode.INVALID_CREDENTIALS,
      );
    });

    it('da el MISMO error si el email no existe (no revela qué emails hay)', async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      const compare = vi.spyOn(bcrypt, 'compare');

      await expectApiError(
        service.login({ email: 'nadie@example.com', password: PASSWORD }),
        UnauthorizedException,
        ErrorCode.INVALID_CREDENTIALS,
      );
      // Aun sin usuario se compara contra un hash para igualar el tiempo de respuesta
      expect(compare).toHaveBeenCalledTimes(1);
      compare.mockRestore();
    });

    it('no deja entrar a un usuario desactivado', async () => {
      prisma.user.findUnique.mockResolvedValue(makeUser({ isActive: false }));
      await expectApiError(
        service.login({ email: 'admin@example.com', password: PASSWORD }),
        ForbiddenException,
        ErrorCode.USER_INACTIVE,
      );
    });

    it('a un usuario desactivado con contraseña incorrecta solo le dice "credenciales inválidas"', async () => {
      prisma.user.findUnique.mockResolvedValue(makeUser({ isActive: false }));
      await expectApiError(
        service.login({ email: 'admin@example.com', password: 'otra' }),
        UnauthorizedException,
        ErrorCode.INVALID_CREDENTIALS,
      );
    });

    it('informa mustChangePassword para que el frontend pida cambiarla', async () => {
      prisma.user.findUnique.mockResolvedValue(makeUser({ mustChangePassword: true }));
      const result = await service.login({ email: 'admin@example.com', password: PASSWORD });
      expect(result.user.mustChangePassword).toBe(true);
    });
  });

  describe('changePassword', () => {
    it('rechaza si la contraseña actual es incorrecta', async () => {
      prisma.user.findUnique.mockResolvedValue({ passwordHash: PASSWORD_HASH });
      await expectApiError(
        service.changePassword(1, { currentPassword: 'mal', newPassword: 'NuevaClave2026' }),
        BadRequestException,
        ErrorCode.INVALID_CURRENT_PASSWORD,
      );
      expect(prisma.user.update).not.toHaveBeenCalled();
    });

    it('rechaza si la nueva contraseña es igual a la actual', async () => {
      prisma.user.findUnique.mockResolvedValue({ passwordHash: PASSWORD_HASH });
      await expectApiError(
        service.changePassword(1, { currentPassword: PASSWORD, newPassword: PASSWORD }),
        BadRequestException,
        ErrorCode.PASSWORD_REUSED,
      );
    });

    it('rechaza contraseñas de más de 72 bytes (límite de bcrypt)', async () => {
      prisma.user.findUnique.mockResolvedValue({ passwordHash: PASSWORD_HASH });
      await expectApiError(
        service.changePassword(1, {
          currentPassword: PASSWORD,
          newPassword: 'Ññ1' + 'ñ'.repeat(40), // < 72 caracteres pero > 72 bytes
        }),
        BadRequestException,
        ErrorCode.WEAK_PASSWORD,
      );
    });

    it('guarda el nuevo hash, apaga mustChangePassword, marca passwordChangedAt y devuelve un token nuevo', async () => {
      prisma.user.findUnique.mockResolvedValue({ passwordHash: PASSWORD_HASH });
      prisma.user.update.mockResolvedValue(
        makeUser({ mustChangePassword: false, passwordHash: undefined, isActive: undefined }),
      );

      const result = await service.changePassword(1, {
        currentPassword: PASSWORD,
        newPassword: 'NuevaClave2026',
      });

      const { data } = prisma.user.update.mock.calls[0][0];
      expect(data.mustChangePassword).toBe(false);
      expect(data.passwordChangedAt).toBeInstanceOf(Date);
      expect(await bcrypt.compare('NuevaClave2026', data.passwordHash)).toBe(true);
      expect(result.accessToken).toEqual(expect.any(String));
    });
  });
});
