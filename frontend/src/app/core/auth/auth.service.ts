import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import type { AuthUser, LoginResponse } from '../api/api.types';
import { homeUrlFor } from './roles';
import { SessionStorage, StoredSession, tokenExpiresAt } from './session-storage';

/**
 * Estado de la sesión con signals.
 * - token/user se restauran del navegador al arrancar (en el servidor: sin sesión).
 * - Cierra la sesión automáticamente cuando el JWT expira.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly storage = inject(SessionStorage);
  private readonly authUrl = `${environment.apiUrl}/auth`;

  private readonly session = signal<StoredSession | null>(null);
  private expiryTimer: ReturnType<typeof setTimeout> | undefined;

  readonly user = computed(() => this.session()?.user ?? null);
  readonly token = computed(() => this.session()?.token ?? null);
  readonly isLoggedIn = computed(() => this.session() !== null);
  readonly role = computed(() => this.user()?.role ?? null);
  readonly mustChangePassword = computed(() => this.user()?.mustChangePassword ?? false);
  /** A dónde ir después de iniciar sesión (o de cambiar la contraseña). */
  readonly homeUrl = computed(() => {
    const user = this.user();
    if (!user) return '/login';
    return user.mustChangePassword ? '/cambiar-contrasena' : homeUrlFor(user.role);
  });

  constructor() {
    this.restoreSession();
  }

  /** Recupera (de forma síncrona, para los guards) la sesión guardada si el token no ha expirado. */
  private restoreSession(): void {
    const stored = this.storage.read();
    if (!stored) return;
    if (this.isExpired(stored.token)) {
      this.storage.clear();
      return;
    }
    this.setSession(stored);
  }

  /**
   * Se llama al arrancar la app (provideAppInitializer). Trae datos frescos del usuario
   * (rol, mustChangePassword…) sin bloquear el arranque. Si el token ya no vale,
   * el interceptor de errores cierra la sesión.
   * No se hace en el constructor: los interceptores inyectan este servicio (dependencia circular).
   */
  init(): void {
    if (this.session()) this.refreshUser().catch(() => undefined);
  }

  async login(email: string, password: string): Promise<AuthUser> {
    const res = await firstValueFrom(
      this.http.post<LoginResponse>(`${this.authUrl}/login`, { email, password }),
    );
    this.setSession({ token: res.accessToken, user: res.user });
    return res.user;
  }

  async changePassword(currentPassword: string, newPassword: string): Promise<AuthUser> {
    const res = await firstValueFrom(
      this.http.post<LoginResponse>(`${this.authUrl}/change-password`, {
        currentPassword,
        newPassword,
      }),
    );
    // El backend invalida los tokens anteriores: guardamos el nuevo
    this.setSession({ token: res.accessToken, user: res.user });
    return res.user;
  }

  async refreshUser(): Promise<AuthUser | null> {
    if (!this.session()) return null;
    const user = await firstValueFrom(this.http.get<AuthUser>(`${this.authUrl}/me`));
    const current = this.session();
    if (current) this.setSession({ ...current, user });
    return user;
  }

  /** Marca que el backend exige cambiar la contraseña (403 PASSWORD_CHANGE_REQUIRED). */
  markMustChangePassword(): void {
    const current = this.session();
    if (current && !current.user.mustChangePassword) {
      this.setSession({ ...current, user: { ...current.user, mustChangePassword: true } });
    }
  }

  /**
   * Cierra la sesión (en este navegador). El JWT sigue siendo válido en el servidor
   * hasta que expire; desactivar al usuario o cambiar su contraseña sí lo revoca.
   */
  logout(options: { redirect?: boolean; returnUrl?: string; reason?: 'expired' } = {}): void {
    clearTimeout(this.expiryTimer);
    this.session.set(null);
    this.storage.clear();
    if (options.redirect ?? true) {
      const queryParams: Record<string, string> = {};
      if (options.returnUrl) queryParams['returnUrl'] = options.returnUrl;
      if (options.reason) queryParams['motivo'] = options.reason;
      void this.router.navigate(['/login'], { queryParams });
    }
  }

  private setSession(session: StoredSession): void {
    this.session.set(session);
    this.storage.write(session);
    this.scheduleExpiry(session.token);
  }

  private scheduleExpiry(token: string): void {
    clearTimeout(this.expiryTimer);
    const expiresAt = tokenExpiresAt(token);
    if (expiresAt === null || typeof window === 'undefined') return;
    // setTimeout admite como máximo ~24,8 días
    const delay = Math.min(expiresAt - Date.now(), 2_147_483_647);
    this.expiryTimer = setTimeout(
      () => this.logout({ reason: 'expired', returnUrl: this.router.url }),
      Math.max(delay, 0),
    );
  }

  private isExpired(token: string): boolean {
    const expiresAt = tokenExpiresAt(token);
    return expiresAt !== null && expiresAt <= Date.now();
  }
}
