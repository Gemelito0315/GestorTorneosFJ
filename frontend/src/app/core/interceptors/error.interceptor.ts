import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';
import { environment } from '../../../environments/environment';
import { apiErrorCode } from '../api/api-error';
import { AuthService } from '../auth/auth.service';

/** Rutas cuyo 401 significa "datos incorrectos", no "sesión caducada". */
const AUTH_ENDPOINTS = ['/auth/login'];

/**
 * Reacciona a errores de sesión de la API:
 *  - 401 → cierra la sesión y manda al login (recordando la página actual).
 *  - 403 PASSWORD_CHANGE_REQUIRED → manda a la pantalla de cambio obligatorio.
 * El error se re-lanza para que cada pantalla pueda mostrar su mensaje.
 */
export const errorInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(AuthService);
  const router = inject(Router);

  return next(req).pipe(
    catchError((error: unknown) => {
      const isApi = req.url.startsWith(environment.apiUrl);
      if (isApi && error instanceof HttpErrorResponse) {
        const isAuthEndpoint = AUTH_ENDPOINTS.some((path) => req.url.endsWith(path));

        if (error.status === 401 && !isAuthEndpoint && auth.isLoggedIn()) {
          auth.logout({ reason: 'expired', returnUrl: router.url });
        } else if (
          error.status === 403 &&
          apiErrorCode(error) === 'PASSWORD_CHANGE_REQUIRED'
        ) {
          auth.markMustChangePassword();
          void router.navigateByUrl('/cambiar-contrasena');
        }
      }
      return throwError(() => error);
    }),
  );
};
