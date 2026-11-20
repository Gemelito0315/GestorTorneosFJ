/**
 * Regla del dueño: los jugadores NUNCA se inscriben solos a un torneo (primero tienen que pagar).
 * Solo ADMIN o SUPER_ADMIN inscriben, cambian o retiran inscripciones; un PLAYER solo puede leer
 * su propia ficha.
 */
import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA } from '@nestjs/common/constants.js';
import { ROLES_KEY } from '../auth/decorators/auth.decorators.js';
import { roleSatisfies } from '../auth/guards/roles.guard.js';
import { Role } from '../generated/prisma/client.js';
import { MePlayerController } from '../players/me-player.controller.js';
import { AdminTournamentsController } from './admin-tournaments.controller.js';
import { TournamentsController } from './tournaments.controller.js';

type Handler = (...args: unknown[]) => unknown;

const rolesOf = (controller: abstract new (...args: never[]) => unknown, handler: Handler): Role[] | undefined =>
  (Reflect.getMetadata(ROLES_KEY, handler) as Role[] | undefined) ?? (Reflect.getMetadata(ROLES_KEY, controller) as Role[] | undefined);

describe('inscripciones: solo ADMIN o SUPER_ADMIN', () => {
  const proto = TournamentsController.prototype as unknown as Record<string, Handler>;

  it.each(['enroll', 'updateEnrollment', 'changeCategory', 'withdraw'])('%s exige ADMIN (un PLAYER no pasa)', (name) => {
    const roles = rolesOf(TournamentsController, proto[name]);
    expect(roles).toEqual([Role.ADMIN]);
    expect(roles!.some((r) => roleSatisfies(Role.PLAYER, r))).toBe(false);
    expect(roles!.some((r) => roleSatisfies(Role.SUPER_ADMIN, r))).toBe(true);
  });

  it.each(['setCheckIn', 'checkInPreview', 'closeCheckIn', 'closeCheckInPreview', 'reopenCheckIn'])(
    'check-in: %s exige ADMIN (un PLAYER no pasa)',
    (name) => {
      const admin = AdminTournamentsController.prototype as unknown as Record<string, Handler>;
      const roles = rolesOf(AdminTournamentsController, admin[name]);
      expect(roles).toEqual([Role.ADMIN]);
      expect(roles!.some((r) => roleSatisfies(Role.PLAYER, r))).toBe(false);
    },
  );

  it('la tabla de distancias del hándicap es solo del SUPER_ADMIN', () => {
    expect(rolesOf(TournamentsController, proto.setCategoryDistances)).toEqual([Role.SUPER_ADMIN]);
  });

  it('las rutas del jugador (/me) son solo de lectura', () => {
    const me = MePlayerController.prototype as unknown as Record<string, Handler>;
    const handlers = Object.getOwnPropertyNames(MePlayerController.prototype).filter((n) => n !== 'constructor');
    expect(handlers.length).toBeGreaterThan(0);
    for (const name of handlers) {
      expect(Reflect.getMetadata(METHOD_METADATA, me[name])).toBe(RequestMethod.GET);
    }
  });
});
