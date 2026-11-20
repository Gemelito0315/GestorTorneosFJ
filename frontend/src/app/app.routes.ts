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
      {
        path: 'torneos',
        title: title('Torneos'),
        loadComponent: () =>
          import('./features/public/tournaments/tournaments-list').then((m) => m.TournamentsList),
      },
      {
        path: 'torneos/:id',
        title: title('Torneo'),
        loadComponent: () =>
          import('./features/public/tournaments/tournament-detail').then((m) => m.TournamentDetailPage),
      },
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
        path: 'jugadores/:id/comparar',
        title: title('Cara a cara'),
        loadComponent: () =>
          import('./features/public/players/head-to-head').then((m) => m.HeadToHeadPage),
      },
      {
        path: 'ranking',
        title: title('Ranking'),
        loadComponent: () => import('./features/public/ranking/ranking').then((m) => m.RankingPageComponent),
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
          {
            path: 'torneos',
            title: title('Torneos'),
            data: { mode: 'manage' },
            loadComponent: () =>
              import('./features/super-admin/tournaments/super-admin-tournaments').then((m) => m.PanelTournaments),
          },
          {
            path: 'torneos/nuevo',
            title: title('Nuevo torneo'),
            loadComponent: () =>
              import('./features/super-admin/tournaments/tournament-wizard').then((m) => m.TournamentWizard),
          },
          {
            path: 'torneos/:id',
            title: title('Gestionar torneo'),
            loadComponent: () =>
              import('./features/super-admin/tournaments/tournament-manage').then((m) => m.TournamentManage),
          },
        ],
      },
      {
        path: 'admin',
        canActivate: [roleGuard('ADMIN')], // SUPER_ADMIN también entra
        children: [
          {
            path: '',
            title: title('Panel de administración'),
            loadComponent: () =>
              import('./features/admin/dashboard/admin-dashboard').then((m) => m.AdminDashboard),
          },
          {
            path: 'jugadores',
            title: title('Jugadores'),
            loadComponent: () =>
              import('./features/admin/players/admin-players-page').then((m) => m.AdminPlayersPage),
          },
          {
            path: 'torneos',
            title: title('Inscripciones'),
            data: { mode: 'enroll' },
            loadComponent: () =>
              import('./features/super-admin/tournaments/super-admin-tournaments').then((m) => m.PanelTournaments),
          },
          {
            path: 'torneos/:id/inscripciones',
            title: title('Inscripciones'),
            loadComponent: () =>
              import('./features/admin/tournaments/enrollments-page').then((m) => m.EnrollmentsPage),
          },
          {
            path: 'torneos/:id/check-in',
            title: title('Check-in'),
            loadComponent: () => import('./features/admin/tournaments/check-in-page').then((m) => m.CheckInPage),
          },
          {
            path: 'partidas',
            title: title('Partidas y resultados'),
            data: { mode: 'matches' },
            loadComponent: () =>
              import('./features/super-admin/tournaments/super-admin-tournaments').then((m) => m.PanelTournaments),
          },
          {
            path: 'partidas/:id',
            title: title('Resultado'),
            loadComponent: () => import('./features/admin/matches/result-page').then((m) => m.ResultPage),
          },
          {
            path: 'torneos/:id/partidas',
            title: title('Partidas'),
            loadComponent: () => import('./features/admin/matches/matches-page').then((m) => m.MatchesPage),
          },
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
