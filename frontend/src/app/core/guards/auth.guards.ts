import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import type { Role } from '../api/api.types';
import { AuthService } from '../auth/auth.service';
import { roleSatisfies } from '../auth/roles';

const CHANGE_PASSWORD_URL = '/cambiar-contrasena';

/** Requiere sesión. Si hay cambio de contraseña pendiente, solo deja entrar a esa pantalla. */
export const authGuard: CanActivateFn = (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);

  if (!auth.isLoggedIn()) {
    return router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
  }
  if (auth.mustChangePassword() && !state.url.startsWith(CHANGE_PASSWORD_URL)) {
    return router.createUrlTree([CHANGE_PASSWORD_URL]);
  }
  return true;
};

/**
 * Requiere uno de los roles indicados (SUPER_ADMIN cumple ADMIN).
 * Úsalo después de authGuard: canActivate: [authGuard, roleGuard('ADMIN')]
 */
export function roleGuard(...roles: Role[]): CanActivateFn {
  return () => {
    const auth = inject(AuthService);
    const router = inject(Router);
    const role = auth.role();
    if (role && roles.some((required) => roleSatisfies(role, required))) {
      return true;
    }
    // Con sesión pero sin permiso → a su propio panel
    return router.createUrlTree([role ? auth.homeUrl() : '/login']);
  };
}

/** Solo para visitantes sin sesión (p. ej. el login): si ya entró, va a su panel. */
export const guestGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  return auth.isLoggedIn() ? inject(Router).createUrlTree([auth.homeUrl()]) : true;
};
