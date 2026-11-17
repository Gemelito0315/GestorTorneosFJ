import { Routes } from '@angular/router';
import { authGuard, guestGuard, roleGuard } from './core/guards/auth.guards';
import { PanelLayout } from './core/layout/panel-layout/panel-layout';
import { PublicLayout } from './core/layout/public-layout/public-layout';
import { UnderConstruction } from './shared/under-construction/under-construction';

const APP_NAME = 'Tres Bandas';
const title = (page: string) => `${page} · ${APP_NAME}`;

/**
 * Rutas de la app. Cómo se renderiza cada una (SSR o solo navegador) está en app.routes.server.ts.
 * Las páginas se cargan bajo demanda (loadComponent) para que el inicio pese poco.
 */
export const routes: Routes = [
  // ── Sitio público ──
  {
    path: '',
    component: PublicLayout,
    children: [
      {
        path: '',
        title: `${APP_NAME} · Torneos de billar a tres bandas`,
        loadComponent: () => import('./features/public/home/home').then((m) => m.Home),
      },
      { path: 'torneos', title: title('Torneos'), component: UnderConstruction, data: { title: 'Torneos' } },
      {
        path: 'jugadores',
        title: title('Jugadores'),
        loadComponent: () =>
          import('./features/public/players/players-search').then((m) => m.PlayersSearch),
      },
      {
        path: 'jugadores/:id',
        title: title('Jugador'),
        loadComponent: () =>
          import('./features/public/players/player-profile').then((m) => m.PlayerProfile),
      },
      {
        path: 'login',
        title: title('Ingresar'),
        canActivate: [guestGuard],
        loadComponent: () => import('./features/auth/login/login').then((m) => m.Login),
      },
      {
        path: 'cambiar-contrasena',
        title: title('Cambiar contraseña'),
        canActivate: [authGuard],
        loadComponent: () =>
          import('./features/auth/change-password/change-password').then((m) => m.ChangePassword),
      },
    ],
  },

  // ── Paneles (requieren sesión) ──
  {
    path: '',
    component: PanelLayout,
    canActivate: [authGuard],
    children: [
      {
        path: 'super-admin',
        canActivate: [roleGuard('SUPER_ADMIN')],
        children: [
          {
            path: '',
            title: title('Panel'),
            loadComponent: () =>
              import('./features/super-admin/super-admin-home').then((m) => m.SuperAdminHome),
          },
          {
            path: 'admins',
            title: title('Administradores'),
            loadComponent: () =>
              import('./features/super-admin/admins/admins-page').then((m) => m.AdminsPage),
          },
          { path: 'torneos', title: title('Torneos'), component: UnderConstruction, data: { title: 'Gestión de torneos' } },
        ],
      },
      {
        path: 'admin',
        canActivate: [roleGuard('ADMIN')], // SUPER_ADMIN también entra
        children: [
          { path: '', title: title('Panel'), component: UnderConstruction, data: { title: 'Panel de administración' } },
          {
            path: 'jugadores',
            title: title('Jugadores'),
            loadComponent: () =>
              import('./features/admin/players/admin-players-page').then((m) => m.AdminPlayersPage),
          },
          { path: 'partidas', title: title('Partidas'), component: UnderConstruction, data: { title: 'Partidas y resultados' } },
        ],
      },
      {
        path: 'mi-perfil',
        title: title('Mi perfil'),
        canActivate: [roleGuard('PLAYER')],
        loadComponent: () => import('./features/player/my-profile').then((m) => m.MyProfile),
      },
    ],
  },

  { path: '**', redirectTo: '' },
];
