import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { environment } from '../../../environments/environment';
import { SESSION_KEY, fakeJwt, fakeUser, storeSession } from '../testing/auth-testing';
import { AuthService } from './auth.service';

function setup(platform: 'browser' | 'server' = 'browser') {
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: PLATFORM_ID, useValue: platform },
    ],
  });
  return {
    auth: TestBed.inject(AuthService),
    http: TestBed.inject(HttpTestingController),
    router: TestBed.inject(Router),
  };
}

describe('AuthService', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => TestBed.inject(HttpTestingController).verify());

  it('login guarda token y usuario, y calcula el panel según el rol', async () => {
    const { auth, http } = setup();
    const token = fakeJwt();
    const promise = auth.login('superadmin@example.com', 'secreto');

    const req = http.expectOne(`${environment.apiUrl}/auth/login`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ email: 'superadmin@example.com', password: 'secreto' });
    req.flush({ accessToken: token, expiresIn: '8h', user: fakeUser({ role: 'SUPER_ADMIN' }) });

    await promise;
    expect(auth.isLoggedIn()).toBe(true);
    expect(auth.token()).toBe(token);
    expect(auth.homeUrl()).toBe('/super-admin');
    expect(JSON.parse(localStorage.getItem(SESSION_KEY)!).token).toBe(token);
  });

  it('si mustChangePassword es true, el destino es el cambio de contraseña', async () => {
    const { auth, http } = setup();
    const promise = auth.login('a@example.com', 'temporal');
    http
      .expectOne(`${environment.apiUrl}/auth/login`)
      .flush({ accessToken: fakeJwt(), expiresIn: '8h', user: fakeUser({ mustChangePassword: true }) });
    await promise;
    expect(auth.homeUrl()).toBe('/cambiar-contrasena');
  });

  it('restaura la sesión guardada en el navegador', () => {
    storeSession(fakeUser({ role: 'PLAYER' }));
    const { auth } = setup();
    expect(auth.isLoggedIn()).toBe(true);
    expect(auth.homeUrl()).toBe('/mi-perfil');
  });

  it('descarta una sesión guardada con el token expirado', () => {
    storeSession(fakeUser(), fakeJwt(-60));
    const { auth } = setup();
    expect(auth.isLoggedIn()).toBe(false);
    expect(localStorage.getItem(SESSION_KEY)).toBeNull();
  });

  it('en el servidor (SSR) no toca localStorage y no hay sesión', () => {
    storeSession(fakeUser());
    const spy = vi.spyOn(Storage.prototype, 'getItem');
    const { auth } = setup('server');
    expect(auth.isLoggedIn()).toBe(false);
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('changePassword reemplaza el token por el nuevo', async () => {
    storeSession(fakeUser({ mustChangePassword: true }), fakeJwt());
    const { auth, http } = setup();
    const newToken = fakeJwt(7200);
    const promise = auth.changePassword('Temporal123', 'NuevaClave2026');
    http
      .expectOne(`${environment.apiUrl}/auth/change-password`)
      .flush({ accessToken: newToken, expiresIn: '8h', user: fakeUser({ mustChangePassword: false }) });
    await promise;
    expect(auth.token()).toBe(newToken);
    expect(auth.mustChangePassword()).toBe(false);
    expect(auth.homeUrl()).toBe('/admin');
  });

  it('logout borra la sesión y manda al login', () => {
    storeSession(fakeUser());
    const { auth, router } = setup();
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    auth.logout({ returnUrl: '/admin', reason: 'expired' });
    expect(auth.isLoggedIn()).toBe(false);
    expect(localStorage.getItem(SESSION_KEY)).toBeNull();
    expect(navigate).toHaveBeenCalledWith(['/login'], {
      queryParams: { returnUrl: '/admin', motivo: 'expired' },
    });
  });

  it('init() refresca los datos del usuario desde /auth/me', async () => {
    storeSession(fakeUser({ email: 'viejo@example.com' }));
    const { auth, http } = setup();
    auth.init();
    http.expectOne(`${environment.apiUrl}/auth/me`).flush(fakeUser({ email: 'nuevo@example.com' }));
    await Promise.resolve();
    expect(auth.user()?.email).toBe('nuevo@example.com');
  });
});
