import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import type {
  AdminPlayer,
  City,
  Page,
  PlayerCategory,
  PlayerWithPassword,
  PublicPlayer,
} from '../../core/api/api.types';

export const PLAYERS_URL = `${environment.apiUrl}/players`;

export interface PlayerFilters {
  search?: string;
  city?: string;
  category?: PlayerCategory | '';
  hasAccount?: boolean;
  page?: number;
  limit?: number;
}

/** Datos del formulario de jugador (crear o editar). */
export interface PlayerFormValue {
  name: string;
  city: string;
  email?: string;
  /** Categoría del jugador (null = sin categoría). */
  category?: PlayerCategory | null;
  /** Nueva foto (ya validada y, si se pidió, recortada). */
  photo?: Blob | null;
  removePhoto?: boolean;
}

/** Convierte filtros en query params, omitiendo los vacíos. */
export function filtersToParams(filters: PlayerFilters): Record<string, string | number | boolean> {
  const params: Record<string, string | number | boolean> = {};
  if (filters.search?.trim()) params['search'] = filters.search.trim();
  if (filters.city?.trim()) params['city'] = filters.city.trim();
  if (filters.category) params['category'] = filters.category;
  if (filters.hasAccount !== undefined) params['hasAccount'] = filters.hasAccount;
  if (filters.page && filters.page > 1) params['page'] = filters.page;
  if (filters.limit) params['limit'] = filters.limit;
  return params;
}

/** Arma el multipart/form-data que espera el backend. */
export function toFormData(value: PlayerFormValue, mode: 'create' | 'edit'): FormData {
  const form = new FormData();
  form.append('name', value.name.trim());
  form.append('city', value.city.trim());
  if (mode === 'create' && value.email?.trim()) form.append('email', value.email.trim());
  // "" = sin categoría (en editar, la quita)
  if (value.category !== undefined) form.append('category', value.category ?? '');
  if (value.photo) {
    const ext = value.photo.type === 'image/png' ? 'png' : value.photo.type === 'image/webp' ? 'webp' : 'jpg';
    form.append('photo', value.photo, `foto.${ext}`);
  } else if (mode === 'edit' && value.removePhoto) {
    form.append('removePhoto', 'true');
  }
  return form;
}

/**
 * Cliente de la API de jugadores (mutaciones y panel).
 * Las páginas públicas leen con httpResource (se integra con SSR y la caché de transferencia).
 */
@Injectable({ providedIn: 'root' })
export class PlayersApi {
  private readonly http = inject(HttpClient);

  listAdmin(filters: PlayerFilters): Promise<Page<AdminPlayer>> {
    return firstValueFrom(
      this.http.get<Page<AdminPlayer>>(`${environment.apiUrl}/admin/players`, {
        params: new HttpParams({ fromObject: filtersToParams(filters) }),
      }),
    );
  }

  cities(): Promise<City[]> {
    return firstValueFrom(this.http.get<City[]>(`${PLAYERS_URL}/cities`));
  }

  create(value: PlayerFormValue): Promise<PlayerWithPassword> {
    return firstValueFrom(this.http.post<PlayerWithPassword>(PLAYERS_URL, toFormData(value, 'create')));
  }

  update(id: number, value: PlayerFormValue): Promise<AdminPlayer> {
    return firstValueFrom(this.http.patch<AdminPlayer>(`${PLAYERS_URL}/${id}`, toFormData(value, 'edit')));
  }

  remove(id: number): Promise<void> {
    return firstValueFrom(this.http.delete<void>(`${PLAYERS_URL}/${id}`));
  }

  createAccount(id: number, email: string): Promise<PlayerWithPassword> {
    return firstValueFrom(this.http.post<PlayerWithPassword>(`${PLAYERS_URL}/${id}/account`, { email }));
  }

  async resetPassword(id: number): Promise<string> {
    const res = await firstValueFrom(
      this.http.post<{ temporaryPassword: string }>(`${PLAYERS_URL}/${id}/reset-password`, {}),
    );
    return res.temporaryPassword;
  }

  setAccountActive(id: number, active: boolean): Promise<AdminPlayer> {
    return firstValueFrom(
      this.http.patch<AdminPlayer>(`${PLAYERS_URL}/${id}/account/${active ? 'activate' : 'deactivate'}`, {}),
    );
  }

  myPlayer(): Promise<PublicPlayer> {
    return firstValueFrom(this.http.get<PublicPlayer>(`${environment.apiUrl}/me/player`));
  }
}
