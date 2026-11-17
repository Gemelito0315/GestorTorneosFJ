import { isPlatformBrowser } from '@angular/common';
import { Injectable, PLATFORM_ID, inject } from '@angular/core';
import type { AuthUser } from '../api/api.types';

export interface StoredSession {
  token: string;
  user: AuthUser;
}

const STORAGE_KEY = 'billar.session';

/**
 * Guarda la sesión en localStorage SOLO en el navegador.
 * En el servidor (SSR) no hay localStorage: se comporta como "sin sesión".
 *
 * ⚠️ Pendiente antes de producción: migrar a cookie httpOnly + CSRF (ver README).
 */
@Injectable({ providedIn: 'root' })
export class SessionStorage {
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  read(): StoredSession | null {
    if (!this.isBrowser) return null;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Partial<StoredSession>;
      return typeof parsed.token === 'string' && parsed.user ? (parsed as StoredSession) : null;
    } catch {
      return null; // datos corruptos o localStorage bloqueado
    }
  }

  write(session: StoredSession): void {
    if (!this.isBrowser) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
    } catch {
      // modo privado / cuota llena: la sesión vive solo en memoria
    }
  }

  clear(): void {
    if (!this.isBrowser) return;
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* ignorar */
    }
  }
}

/** Fecha de expiración (ms) leída del JWT, sin verificar la firma (eso lo hace el backend). */
export function tokenExpiresAt(token: string): number | null {
  try {
    const payload = token.split('.')[1];
    const json = atob(payload.replace(/-/g, '+').replace(/_/g, '/'));
    const exp = (JSON.parse(json) as { exp?: number }).exp;
    return typeof exp === 'number' ? exp * 1000 : null;
  } catch {
    return null;
  }
}
