import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role } from '../../generated/prisma/client.js';
import type { AuthUser } from '../auth.types.js';
import { Public, Roles } from '../decorators/auth.decorators.js';
import { RolesGuard, roleSatisfies } from './roles.guard.js';

/** Controlador de prueba con distintas combinaciones de decoradores. */
class TestController {
  @Public() publicRoute() {}
  anyAuthenticated() {}
  @Roles(Role.ADMIN) adminRoute() {}
  @Roles(Role.SUPER_ADMIN) superAdminRoute() {}
  @Roles(Role.PLAYER) playerRoute() {}
}

@Roles(Role.SUPER_ADMIN)
class SuperAdminController {
  inherited() {}
  @Roles(Role.ADMIN) overridden() {}
}

function contextFor(
  controller: new () => object,
  handler: string,
  role?: Role,
): ExecutionContext {
  const user: AuthUser | undefined = role
    ? { id: 1, email: 'x@example.com', role, mustChangePassword: false, playerId: null }
    : undefined;
  return {
    getHandler: () => (controller.prototype as Record<string, unknown>)[handler],
    getClass: () => controller,
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  } as unknown as ExecutionContext;
}

describe('RolesGuard', () => {
  const guard = new RolesGuard(new Reflector());
  const allows = (ctrl: new () => object, handler: string, role?: Role) =>
    guard.canActivate(contextFor(ctrl, handler, role));

  it('deja pasar rutas @Public() sin usuario', () => {
    expect(allows(TestController, 'publicRoute')).toBe(true);
  });

  it('sin @Roles deja pasar a cualquier usuario autenticado', () => {
    for (const role of Object.values(Role)) {
      expect(allows(TestController, 'anyAuthenticated', role)).toBe(true);
    }
  });

  it('ADMIN puede entrar a rutas ADMIN', () => {
    expect(allows(TestController, 'adminRoute', Role.ADMIN)).toBe(true);
  });

  it('SUPER_ADMIN puede entrar a rutas ADMIN (jerarquía)', () => {
    expect(allows(TestController, 'adminRoute', Role.SUPER_ADMIN)).toBe(true);
  });

  it('PLAYER no puede entrar a rutas ADMIN', () => {
    expect(() => allows(TestController, 'adminRoute', Role.PLAYER)).toThrow(ForbiddenException);
  });

  it('ADMIN no puede entrar a rutas SUPER_ADMIN', () => {
    expect(() => allows(TestController, 'superAdminRoute', Role.ADMIN)).toThrow(
      ForbiddenException,
    );
  });

  it('SUPER_ADMIN no hereda rutas exclusivas de PLAYER', () => {
    expect(() => allows(TestController, 'playerRoute', Role.SUPER_ADMIN)).toThrow(
      ForbiddenException,
    );
    expect(allows(TestController, 'playerRoute', Role.PLAYER)).toBe(true);
  });

  it('rechaza si la ruta exige rol y no hay usuario', () => {
    expect(() => allows(TestController, 'adminRoute')).toThrow(ForbiddenException);
  });

  it('@Roles en la clase aplica a todos sus métodos y el del método tiene prioridad', () => {
    expect(() => allows(SuperAdminController, 'inherited', Role.ADMIN)).toThrow(
      ForbiddenException,
    );
    expect(allows(SuperAdminController, 'overridden', Role.ADMIN)).toBe(true);
  });

  it('roleSatisfies: tabla completa de la jerarquía', () => {
    expect(roleSatisfies(Role.SUPER_ADMIN, Role.SUPER_ADMIN)).toBe(true);
    expect(roleSatisfies(Role.SUPER_ADMIN, Role.ADMIN)).toBe(true);
    expect(roleSatisfies(Role.SUPER_ADMIN, Role.PLAYER)).toBe(false);
    expect(roleSatisfies(Role.ADMIN, Role.SUPER_ADMIN)).toBe(false);
    expect(roleSatisfies(Role.ADMIN, Role.PLAYER)).toBe(false);
    expect(roleSatisfies(Role.PLAYER, Role.ADMIN)).toBe(false);
  });
});
