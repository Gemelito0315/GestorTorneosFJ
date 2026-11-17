import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AuthService } from '../auth/auth.service';
import { fakeJwt, fakeUser, storeSession } from '../testing/auth-testing';
import { authInterceptor } from './auth.interceptor';
import { errorInterceptor } from './error.interceptor';

const API = environment.apiUrl;

function setup() {
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      provideHttpClient(withInterceptors([authInterceptor, errorInterceptor])),
      provideHttpClientTesting(),
    ],
  });
  const router = TestBed.inject(Router);
  vi.spyOn(router, 'navigate').mockResolvedValue(true);
  vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
  return {
    client: TestBed.inject(HttpClient),
    http: TestBed.inject(HttpTestingController),
    auth: TestBed.inject(AuthService),
    router,
  };
}

const apiErrorBody = (status: number, code: string) => ({
  statusCode: status, error: 'x', code, message: 'x', path: '/api/x', timestamp: '',
});

describe('authInterceptor', () => {
  beforeEach(() => localStorage.clear());

  it('añade el Bearer a las peticiones de la API cuando hay sesión', () => {
    const token = fakeJwt();
    storeSession(fakeUser(), token);
    const { client, http } = setup();

    client.get(`${API}/admins`).subscribe();
    expect(http.expectOne(`${API}/admins`).request.headers.get('Authorization')).toBe(`Bearer ${token}`);
  });

  it('no envía el token a otros dominios', () => {
    storeSession(fakeUser());
    const { client, http } = setup();

    client.get('https://otro-sitio.com/datos').subscribe();
    expect(http.expectOne('https://otro-sitio.com/datos').request.headers.has('Authorization')).toBe(false);
  });

  it('sin sesión no añade cabecera', () => {
    const { client, http } = setup();
    client.get(`${API}/health`).subscribe();
    expect(http.expectOne(`${API}/health`).request.headers.has('Authorization')).toBe(false);
  });
});

describe('errorInterceptor', () => {
  beforeEach(() => localStorage.clear());

  it('ante un 401 cierra la sesión y manda al login', async () => {
    storeSession(fakeUser());
    const { client, http, auth, router } = setup();
    const request = firstValueFrom(client.get(`${API}/admins`));
    http.expectOne(`${API}/admins`).flush(apiErrorBody(401, 'TOKEN_INVALID'), { status: 401, statusText: 'Unauthorized' });

    await expect(request).rejects.toBeTruthy();
    expect(auth.isLoggedIn()).toBe(false);
    expect(router.navigate).toHaveBeenCalledWith(['/login'], expect.anything());
  });

  it('un 401 en el login (credenciales malas) NO dispara el cierre de sesión', async () => {
    const { client, http, router } = setup();
    const request = firstValueFrom(client.post(`${API}/auth/login`, {}));
    http.expectOne(`${API}/auth/login`).flush(apiErrorBody(401, 'INVALID_CREDENTIALS'), { status: 401, statusText: 'Unauthorized' });

    await expect(request).rejects.toBeTruthy();
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('un 403 PASSWORD_CHANGE_REQUIRED manda al cambio de contraseña', async () => {
    storeSession(fakeUser());
    const { client, http, auth, router } = setup();
    const request = firstValueFrom(client.get(`${API}/admins`));
    http.expectOne(`${API}/admins`).flush(apiErrorBody(403, 'PASSWORD_CHANGE_REQUIRED'), { status: 403, statusText: 'Forbidden' });

    await expect(request).rejects.toBeTruthy();
    expect(auth.mustChangePassword()).toBe(true);
    expect(router.navigateByUrl).toHaveBeenCalledWith('/cambiar-contrasena');
  });

  it('un 403 normal (sin permiso) no cierra la sesión', async () => {
    storeSession(fakeUser());
    const { client, http, auth } = setup();
    const request = firstValueFrom(client.get(`${API}/admins`));
    http.expectOne(`${API}/admins`).flush(apiErrorBody(403, 'FORBIDDEN'), { status: 403, statusText: 'Forbidden' });

    await expect(request).rejects.toBeTruthy();
    expect(auth.isLoggedIn()).toBe(true);
  });
});
