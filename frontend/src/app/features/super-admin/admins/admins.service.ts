import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../../environments/environment';
import type { AdminUser, CreatedAdmin } from '../../../core/api/api.types';

/** Cliente de /api/admins (solo SUPER_ADMIN). */
@Injectable({ providedIn: 'root' })
export class AdminsService {
  private readonly http = inject(HttpClient);
  private readonly url = `${environment.apiUrl}/admins`;

  list(): Promise<AdminUser[]> {
    return firstValueFrom(this.http.get<AdminUser[]>(this.url));
  }

  create(email: string): Promise<CreatedAdmin> {
    return firstValueFrom(this.http.post<CreatedAdmin>(this.url, { email }));
  }

  activate(id: number): Promise<AdminUser> {
    return firstValueFrom(this.http.patch<AdminUser>(`${this.url}/${id}/activate`, {}));
  }

  deactivate(id: number): Promise<AdminUser> {
    return firstValueFrom(this.http.patch<AdminUser>(`${this.url}/${id}/deactivate`, {}));
  }

  async resetPassword(id: number): Promise<string> {
    const res = await firstValueFrom(
      this.http.post<{ temporaryPassword: string }>(`${this.url}/${id}/reset-password`, {}),
    );
    return res.temporaryPassword;
  }
}
