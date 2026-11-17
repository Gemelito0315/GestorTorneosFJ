import type { Request } from 'express';
import type { Role } from '../generated/prisma/client.js';

/** Contenido del JWT. `iat` (emitido en, segundos) lo añade la librería. */
export interface JwtPayload {
  sub: number;
  role: Role;
  iat?: number;
  exp?: number;
}

/** Usuario autenticado disponible en `request.user` y con @CurrentUser(). */
export interface AuthUser {
  id: number;
  email: string;
  role: Role;
  mustChangePassword: boolean;
  playerId: number | null;
}

export type AuthenticatedRequest = Request & { user?: AuthUser };

/** Campos de User que se exponen como AuthUser (nunca el hash). */
export const AUTH_USER_SELECT = {
  id: true,
  email: true,
  role: true,
  mustChangePassword: true,
  playerId: true,
} as const;
