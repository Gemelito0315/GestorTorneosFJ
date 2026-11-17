import type { Role } from '../api/api.types';

/** Igual que en el backend: SUPER_ADMIN puede todo lo de ADMIN; PLAYER no hereda nada. */
export function roleSatisfies(userRole: Role, required: Role): boolean {
  return userRole === required || (userRole === 'SUPER_ADMIN' && required === 'ADMIN');
}

/** Página de inicio de cada rol después de iniciar sesión. */
export function homeUrlFor(role: Role): string {
  switch (role) {
    case 'SUPER_ADMIN':
      return '/super-admin';
    case 'ADMIN':
      return '/admin';
    case 'PLAYER':
      return '/mi-perfil';
  }
}

export const ROLE_LABELS: Record<Role, string> = {
  SUPER_ADMIN: 'Super admin',
  ADMIN: 'Administrador',
  PLAYER: 'Jugador',
};
