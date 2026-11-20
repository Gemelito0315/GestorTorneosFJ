import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import type {
  AdminTournamentDetail,
  CategoryDistances,
  CheckInPreview,
  CheckInStatus,
  ConfigValidation,
  Enrollment,
  PlayerCategory,
  TournamentConfig,
  TournamentInfo,
  TournamentStatus,
  TournamentTemplate,
} from '../../core/api/api.types';

export const TOURNAMENTS_URL = `${environment.apiUrl}/tournaments`;
export const ADMIN_TOURNAMENTS_URL = `${environment.apiUrl}/admin/tournaments`;

/** Turno: día y hora (ISO con zona) y mesas por sede. */
export interface ShiftInput {
  startsAt: string;
  tables: { venueId: string; tables: number[] }[];
}

/** Resultado de un cambio de inscripciones (el fixture se descarta si existía). */
export interface EnrollmentChange {
  enrollment: Enrollment;
  fixtureDiscarded: boolean;
}

/**
 * Mutaciones de torneos (panel). Las lecturas usan httpResource directamente
 * en las páginas (TOURNAMENTS_URL / ADMIN_TOURNAMENTS_URL).
 */
@Injectable({ providedIn: 'root' })
export class TournamentsApi {
  private readonly http = inject(HttpClient);

  templates(): Promise<TournamentTemplate[]> {
    return firstValueFrom(this.http.get<TournamentTemplate[]>(`${TOURNAMENTS_URL}/templates`));
  }

  validateConfig(config: TournamentConfig, playerCount?: number | null): Promise<ConfigValidation> {
    return firstValueFrom(
      this.http.post<ConfigValidation>(`${TOURNAMENTS_URL}/validate-config`, {
        config,
        ...(playerCount ? { playerCount } : {}),
      }),
    );
  }

  /** Con hándicap se puede enviar la tabla de distancias por categoría (si no, la de por defecto). */
  create(info: TournamentInfo, config: TournamentConfig, categoryDistances?: CategoryDistances | null): Promise<AdminTournamentDetail> {
    const body = { ...info, config, ...(config.rules.handicap && categoryDistances ? { categoryDistances } : {}) };
    return firstValueFrom(this.http.post<AdminTournamentDetail>(TOURNAMENTS_URL, body));
  }

  /** Hándicap (SUPER_ADMIN): tabla de distancias; solo hasta que se juegue la primera partida. */
  setCategoryDistances(id: number, table: CategoryDistances): Promise<AdminTournamentDetail> {
    return firstValueFrom(this.http.put<AdminTournamentDetail>(`${TOURNAMENTS_URL}/${id}/category-distances`, table));
  }

  /** Hándicap: categoría de un inscrito (y su distancia); solo si todavía no jugó. */
  changeCategory(id: number, enrollmentId: number, category: PlayerCategory): Promise<AdminTournamentDetail> {
    return firstValueFrom(
      this.http.patch<AdminTournamentDetail>(`${TOURNAMENTS_URL}/${id}/players/${enrollmentId}/category`, { category }),
    );
  }

  update(id: number, changes: Partial<TournamentInfo> & { config?: TournamentConfig }): Promise<AdminTournamentDetail> {
    return firstValueFrom(this.http.patch<AdminTournamentDetail>(`${TOURNAMENTS_URL}/${id}`, changes));
  }

  remove(id: number): Promise<void> {
    return firstValueFrom(this.http.delete<void>(`${TOURNAMENTS_URL}/${id}`));
  }

  generateFixture(id: number): Promise<AdminTournamentDetail> {
    return firstValueFrom(this.http.post<AdminTournamentDetail>(`${TOURNAMENTS_URL}/${id}/fixture`, {}));
  }

  /** "Generar cuadro" (ADMIN+): rehace la eliminación con los que clasifiquen (ronda de ajuste si hace falta). */
  generateBracket(id: number): Promise<AdminTournamentDetail> {
    return firstValueFrom(this.http.post<AdminTournamentDetail>(`${ADMIN_TOURNAMENTS_URL}/${id}/knockout`, {}));
  }

  discardFixture(id: number): Promise<AdminTournamentDetail> {
    return firstValueFrom(this.http.delete<AdminTournamentDetail>(`${TOURNAMENTS_URL}/${id}/fixture`));
  }

  changeStatus(id: number, status: TournamentStatus): Promise<AdminTournamentDetail> {
    return firstValueFrom(this.http.patch<AdminTournamentDetail>(`${TOURNAMENTS_URL}/${id}/status`, { status }));
  }

  movePlayer(id: number, enrollmentId: number, toGroupId: number): Promise<AdminTournamentDetail> {
    return firstValueFrom(
      this.http.post<AdminTournamentDetail>(`${TOURNAMENTS_URL}/${id}/groups/move`, { enrollmentId, toGroupId }),
    );
  }

  swapPlayers(id: number, enrollmentIdA: number, enrollmentIdB: number): Promise<AdminTournamentDetail> {
    return firstValueFrom(
      this.http.post<AdminTournamentDetail>(`${TOURNAMENTS_URL}/${id}/groups/swap`, { enrollmentIdA, enrollmentIdB }),
    );
  }

  enroll(id: number, playerId: number, extra: { seed?: number | null; category?: PlayerCategory; shiftId?: number | null } = {}): Promise<EnrollmentChange> {
    return firstValueFrom(this.http.post<EnrollmentChange>(`${TOURNAMENTS_URL}/${id}/players`, { playerId, ...extra }));
  }

  updateEnrollment(
    id: number,
    enrollmentId: number,
    changes: { seed?: number | null; shiftId?: number | null },
  ): Promise<EnrollmentChange> {
    return firstValueFrom(
      this.http.patch<EnrollmentChange>(`${TOURNAMENTS_URL}/${id}/players/${enrollmentId}`, changes),
    );
  }

  withdraw(id: number, enrollmentId: number): Promise<EnrollmentChange> {
    return firstValueFrom(this.http.delete<EnrollmentChange>(`${TOURNAMENTS_URL}/${id}/players/${enrollmentId}`));
  }

  // ─────────────── Horarios de grupos (turnos) ───────────────

  createShift(id: number, shift: ShiftInput): Promise<AdminTournamentDetail> {
    return firstValueFrom(this.http.post<AdminTournamentDetail>(`${ADMIN_TOURNAMENTS_URL}/${id}/shifts`, shift));
  }

  updateShift(id: number, shiftId: number, shift: Partial<ShiftInput>): Promise<AdminTournamentDetail> {
    return firstValueFrom(this.http.patch<AdminTournamentDetail>(`${ADMIN_TOURNAMENTS_URL}/${id}/shifts/${shiftId}`, shift));
  }

  deleteShift(id: number, shiftId: number): Promise<AdminTournamentDetail> {
    return firstValueFrom(this.http.delete<AdminTournamentDetail>(`${ADMIN_TOURNAMENTS_URL}/${id}/shifts/${shiftId}`));
  }

  /** Sortea (o vuelve a sortear) los grupos de un turno (ADMIN+). */
  drawShift(id: number, shiftId: number, keepGroupCount = false): Promise<AdminTournamentDetail> {
    return firstValueFrom(
      this.http.post<AdminTournamentDetail>(`${ADMIN_TOURNAMENTS_URL}/${id}/shifts/${shiftId}/draw`, { keepGroupCount }),
    );
  }

  // ─────────────── Check-in del día (ADMIN+) ───────────────

  /** Presente / ausente / sin confirmar. */
  setCheckIn(id: number, enrollmentId: number, status: CheckInStatus): Promise<AdminTournamentDetail & { changedMatches: number }> {
    return firstValueFrom(
      this.http.put<AdminTournamentDetail & { changedMatches: number }>(`${ADMIN_TOURNAMENTS_URL}/${id}/check-in/${enrollmentId}`, { status }),
    );
  }

  /** Qué partidas cambian si el inscrito pasa a `status` (sin guardar). */
  checkInPreview(id: number, enrollmentId: number, status: CheckInStatus): Promise<CheckInPreview> {
    return firstValueFrom(
      this.http.get<CheckInPreview>(`${ADMIN_TOURNAMENTS_URL}/${id}/check-in/${enrollmentId}/preview`, { params: { status } }),
    );
  }

  /** Quiénes quedan ausentes al cerrar el check-in (del turno, o del torneo sin turnos) y qué pasa a W.O. */
  closeCheckInPreview(id: number, shiftId: number | null): Promise<CheckInPreview> {
    return firstValueFrom(
      this.http.get<CheckInPreview>(`${ADMIN_TOURNAMENTS_URL}/${id}/check-in/close-preview`, { params: shiftId ? { shiftId } : {} }),
    );
  }

  closeCheckIn(id: number, shiftId: number | null): Promise<AdminTournamentDetail & { changedMatches: number }> {
    return firstValueFrom(
      this.http.post<AdminTournamentDetail & { changedMatches: number }>(`${ADMIN_TOURNAMENTS_URL}/${id}/check-in/close`, shiftId ? { shiftId } : {}),
    );
  }

  reopenCheckIn(id: number, shiftId: number): Promise<AdminTournamentDetail> {
    return firstValueFrom(this.http.post<AdminTournamentDetail>(`${ADMIN_TOURNAMENTS_URL}/${id}/shifts/${shiftId}/check-in/reopen`, {}));
  }

  // ─────────────── Foto de portada ───────────────

  uploadCover(id: number, file: File): Promise<{ coverPhotoKey: string; coverPhotoUrl: string }> {
    const form = new FormData();
    form.append('photo', file, file.name);
    return firstValueFrom(this.http.post<{ coverPhotoKey: string; coverPhotoUrl: string }>(`${ADMIN_TOURNAMENTS_URL}/${id}/cover`, form));
  }

  deleteCover(id: number): Promise<void> {
    return firstValueFrom(this.http.delete<void>(`${ADMIN_TOURNAMENTS_URL}/${id}/cover`));
  }
}
