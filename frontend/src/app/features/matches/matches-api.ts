import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import type { AdminMatchDetail, RetirementPreview } from '../../core/api/api.types';
import type { ResultInput, SetMatchInput, Side } from './result-rules';

export const ADMIN_MATCHES_URL = `${environment.apiUrl}/admin/matches`;
const ADMIN_TOURNAMENTS_URL = `${environment.apiUrl}/admin/tournaments`;

/** Mutaciones de partidas (panel ADMIN+). Las lecturas usan httpResource en las páginas. */
@Injectable({ providedIn: 'root' })
export class MatchesApi {
  private readonly http = inject(HttpClient);

  schedule(id: number, body: { scheduledAt?: string | null; tableNumber?: number | null; venueName?: string | null }) {
    return firstValueFrom(this.http.patch<AdminMatchDetail>(`${ADMIN_MATCHES_URL}/${id}/schedule`, body));
  }

  setStatus(id: number, status: 'EN_JUEGO' | 'PENDIENTE') {
    return firstValueFrom(this.http.patch<AdminMatchDetail>(`${ADMIN_MATCHES_URL}/${id}/status`, { status }));
  }

  saveResult(id: number, result: ResultInput, expectedUpdatedAt?: string) {
    return firstValueFrom(
      this.http.put<AdminMatchDetail>(`${ADMIN_MATCHES_URL}/${id}/result`, { ...result, expectedUpdatedAt }),
    );
  }

  saveSetsResult(id: number, body: SetMatchInput & { expectedUpdatedAt?: string }) {
    return firstValueFrom(this.http.put<AdminMatchDetail>(`${ADMIN_MATCHES_URL}/${id}/sets`, body));
  }

  walkover(id: number, winnerSide: Side, note?: string, expectedUpdatedAt?: string) {
    return firstValueFrom(
      this.http.post<AdminMatchDetail>(`${ADMIN_MATCHES_URL}/${id}/walkover`, { winnerSide, note, expectedUpdatedAt }),
    );
  }

  annul(id: number, note?: string) {
    return firstValueFrom(this.http.delete<AdminMatchDetail>(`${ADMIN_MATCHES_URL}/${id}/result`, { body: { note } }));
  }

  retirePreview(tournamentId: number, enrollmentId: number) {
    return firstValueFrom(
      this.http.get<RetirementPreview>(`${ADMIN_TOURNAMENTS_URL}/${tournamentId}/players/${enrollmentId}/retire-preview`),
    );
  }

  retire(tournamentId: number, enrollmentId: number, reason: string) {
    return firstValueFrom(
      this.http.post<{ player: string; changedMatches: number }>(
        `${ADMIN_TOURNAMENTS_URL}/${tournamentId}/players/${enrollmentId}/retire`,
        { reason },
      ),
    );
  }

  resolveTie(tournamentId: number, body: { phaseId: number; groupId: number | null; playerIds: number[]; note: string }) {
    return firstValueFrom(this.http.post<{ ok: true }>(`${ADMIN_TOURNAMENTS_URL}/${tournamentId}/tiebreaks`, body));
  }

  uploadSheetPhoto(id: number, file: File) {
    const formData = new FormData();
    formData.append('photo', file);
    return firstValueFrom(
      this.http.post<{ sheetPhotoUrl: string }>(`${ADMIN_MATCHES_URL}/${id}/sheet-photo`, formData),
    );
  }

  deleteSheetPhoto(id: number) {
    return firstValueFrom(
      this.http.delete<{ ok: true }>(`${ADMIN_MATCHES_URL}/${id}/sheet-photo`),
    );
  }
}
