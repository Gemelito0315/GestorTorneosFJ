import type { Role } from '../../api/api.types';
import type { IconName } from '../../../shared/icon/icon';
import { roleSatisfies } from '../../auth/roles';

export interface PanelMenuItem {
  label: string;
  path: string;
  icon: IconName;
  /** Roles que ven la opción (SUPER_ADMIN ve también las de ADMIN). */
  roles: Role[];
  exact?: boolean;
}

export interface PanelMenuSection {
  title: string;
  items: PanelMenuItem[];
}

/** Menú lateral del panel. Añade aquí las secciones de cada módulo nuevo. */
export const PANEL_MENU: PanelMenuSection[] = [
  {
    title: 'Super admin',
    items: [
      { label: 'Resumen', path: '/super-admin', icon: 'home', roles: ['SUPER_ADMIN'], exact: true },
      { label: 'Administradores', path: '/super-admin/admins', icon: 'shield', roles: ['SUPER_ADMIN'] },
      { label: 'Torneos', path: '/super-admin/torneos', icon: 'trophy', roles: ['SUPER_ADMIN'] },
    ],
  },
  {
    title: 'Administración',
    items: [
      { label: 'Resumen', path: '/admin', icon: 'home', roles: ['ADMIN'], exact: true },
      { label: 'Jugadores', path: '/admin/jugadores', icon: 'users', roles: ['ADMIN'] },
      { label: 'Inscripciones', path: '/admin/torneos', icon: 'list', roles: ['ADMIN'] },
      { label: 'Partidas y resultados', path: '/admin/partidas', icon: 'bar-chart', roles: ['ADMIN'] },
    ],
  },
  {
    title: 'Jugador',
    items: [{ label: 'Mi perfil', path: '/mi-perfil', icon: 'user', roles: ['PLAYER'] }],
  },
];

/** Secciones visibles para un rol (sin secciones vacías). */
export function menuForRole(role: Role): PanelMenuSection[] {
  return PANEL_MENU.map((section) => ({
    ...section,
    items: section.items.filter((item) => item.roles.some((r) => roleSatisfies(role, r))),
  }))
    .map((section) =>
      // El SUPER_ADMIN ya tiene su propio "Resumen": no repetir el del ADMIN
      role === 'SUPER_ADMIN'
        ? { ...section, items: section.items.filter((i) => i.path !== '/admin') }
        : section,
    )
    .filter((section) => section.items.length > 0);
}
