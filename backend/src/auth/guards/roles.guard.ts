import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role } from '../../generated/prisma/client.js';
import type { AuthenticatedRequest } from '../auth.types.js';
import { IS_PUBLIC_KEY, ROLES_KEY } from '../decorators/auth.decorators.js';

/** SUPER_ADMIN puede hacer todo lo que hace un ADMIN. PLAYER no hereda nada. */
export function roleSatisfies(userRole: Role, required: Role): boolean {
  return (
    userRole === required ||
    (userRole === Role.SUPER_ADMIN && required === Role.ADMIN)
  );
}

/**
 * Guard GLOBAL que aplica @Roles(). Se ejecuta después de JwtAuthGuard,
 * así que request.user ya está cargado.
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets)) {
      return true;
    }

    const required = this.reflector.getAllAndOverride<Role[] | undefined>(
      ROLES_KEY,
      targets,
    );
    if (!required?.length) return true;

    const user = context.switchToHttp().getRequest<AuthenticatedRequest>().user;
    if (user && required.some((role) => roleSatisfies(user.role, role))) {
      return true;
    }
    throw new ForbiddenException();
  }
}
