import {
  createParamDecorator,
  ExecutionContext,
  SetMetadata,
} from '@nestjs/common';
import type { Role } from '../../generated/prisma/client.js';
import type { AuthenticatedRequest, AuthUser } from '../auth.types.js';

export const IS_PUBLIC_KEY = 'isPublic';
export const ROLES_KEY = 'roles';
export const ALLOW_PENDING_PASSWORD_KEY = 'allowPendingPassword';

/** Ruta abierta: no requiere token (p. ej. login, /health, GET públicos). */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

/**
 * Roles que pueden usar la ruta. SUPER_ADMIN cumple también @Roles(Role.ADMIN).
 * Sin @Roles, cualquier usuario autenticado puede entrar.
 */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);

/** Permite la ruta aunque el usuario tenga mustChangePassword = true. */
export const AllowPendingPasswordChange = () =>
  SetMetadata(ALLOW_PENDING_PASSWORD_KEY, true);

/** Inyecta el usuario autenticado: `me(@CurrentUser() user: AuthUser)`. */
export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthUser | undefined =>
    ctx.switchToHttp().getRequest<AuthenticatedRequest>().user,
);
