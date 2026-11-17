import type { AuthUser, Role } from '../api/api.types';

/** Crea un JWT de prueba (sin firma válida: el frontend solo lee `exp`). */
export function fakeJwt(expiresInSeconds = 3600): string {
  const encode = (obj: object) =>
    btoa(JSON.stringify(obj)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  const exp = Math.floor(Date.now() / 1000) + expiresInSeconds;
  return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: 1, exp })}.firma`;
}

export function fakeUser(overrides: Partial<AuthUser> = {}): AuthUser {
  return {
    id: 1,
    email: 'admin@example.com',
    role: 'ADMIN' as Role,
    mustChangePassword: false,
    playerId: null,
    ...overrides,
  };
}

export const SESSION_KEY = 'billar.session';

export function storeSession(user: AuthUser, token = fakeJwt()) {
  localStorage.setItem(SESSION_KEY, JSON.stringify({ token, user }));
}
