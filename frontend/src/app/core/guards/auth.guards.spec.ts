import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import {
  ActivatedRouteSnapshot,
  CanActivateFn,
  Router,
  RouterStateSnapshot,
  UrlTree,
  provideRouter,
} from '@angular/router';
import type { AuthUser } from '../api/api.types';
import { fakeUser, storeSession } from '../testing/auth-testing';
import { authGuard, guestGuard, roleGuard } from './auth.guards';

function run(guard: CanActivateFn, url: string, user?: AuthUser) {
  localStorage.clear();
  if (user) storeSession(user);
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
  });
  const result = TestBed.runInInjectionContext(() =>
    guard({} as ActivatedRouteSnapshot, { url } as RouterStateSnapshot),
  );
  return result instanceof UrlTree ? TestBed.inject(Router).serializeUrl(result) : result;
}

describe('guards', () => {
  describe('authGuard', () => {
    it('sin sesión → login recordando la página', () => {
      expect(run(authGuard, '/admin/jugadores')).toBe('/login?returnUrl=%2Fadmin%2Fjugadores');
    });
    it('con sesión → deja pasar', () => {
      expect(run(authGuard, '/admin', fakeUser())).toBe(true);
    });
    it('con contraseña temporal → solo el cambio de contraseña', () => {
      const user = fakeUser({ mustChangePassword: true });
      expect(run(authGuard, '/admin', user)).toBe('/cambiar-contrasena');
      expect(run(authGuard, '/cambiar-contrasena', user)).toBe(true);
    });
  });

  describe('roleGuard', () => {
    it('/admin: ADMIN y SUPER_ADMIN entran', () => {
      expect(run(roleGuard('ADMIN'), '/admin', fakeUser({ role: 'ADMIN' }))).toBe(true);
      expect(run(roleGuard('ADMIN'), '/admin', fakeUser({ role: 'SUPER_ADMIN' }))).toBe(true);
    });
    it('/admin: PLAYER va a su perfil', () => {
      expect(run(roleGuard('ADMIN'), '/admin', fakeUser({ role: 'PLAYER' }))).toBe('/mi-perfil');
    });
    it('/super-admin: solo SUPER_ADMIN (ADMIN va a su panel)', () => {
      expect(run(roleGuard('SUPER_ADMIN'), '/super-admin', fakeUser({ role: 'SUPER_ADMIN' }))).toBe(true);
      expect(run(roleGuard('SUPER_ADMIN'), '/super-admin', fakeUser({ role: 'ADMIN' }))).toBe('/admin');
    });
    it('/mi-perfil: solo PLAYER (el SUPER_ADMIN no hereda el rol de jugador)', () => {
      expect(run(roleGuard('PLAYER'), '/mi-perfil', fakeUser({ role: 'PLAYER' }))).toBe(true);
      expect(run(roleGuard('PLAYER'), '/mi-perfil', fakeUser({ role: 'SUPER_ADMIN' }))).toBe('/super-admin');
    });
  });

  describe('guestGuard', () => {
    it('sin sesión deja ver el login', () => {
      expect(run(guestGuard, '/login')).toBe(true);
    });
    it('con sesión manda a su panel', () => {
      expect(run(guestGuard, '/login', fakeUser({ role: 'ADMIN' }))).toBe('/admin');
    });
  });
});
