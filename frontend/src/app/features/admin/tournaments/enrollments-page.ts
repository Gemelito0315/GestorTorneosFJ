import { httpResource } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  input,
  linkedSignal,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { environment } from '../../../../environments/environment';
import { toFriendlyError } from '../../../core/api/api-error';
import type { AdminPlayer, AdminTournamentDetail, Enrollment, Page, RetirementPreview } from '../../../core/api/api.types';
import { AuthService } from '../../../core/auth/auth.service';
import { ToastService } from '../../../core/ui/toast.service';
import { Alert } from '../../../shared/alert/alert';
import { Icon } from '../../../shared/icon/icon';
import { Modal } from '../../../shared/modal/modal';
import { MatchesApi } from '../../matches/matches-api';
import { PlayerAvatar } from '../../../shared/player-avatar/player-avatar';
import { filtersToParams } from '../../players/players-api';
import { STATUS_BADGE, STATUS_LABELS, formatDateRange } from '../../tournaments/tournament-labels';
import { ADMIN_TOURNAMENTS_URL, type EnrollmentChange, TournamentsApi } from '../../tournaments/tournaments-api';

/**
 * Inscripciones de un torneo (ADMIN y SUPER_ADMIN): buscar jugadores, inscribir,
 * siembra (cabeza de serie), hándicap y retirar. Solo con el torneo en BORRADOR.
 * Con el torneo EN CURSO: retirar a un jugador (sus partidas pendientes las gana el rival).
 */
@Component({
  selector: 'app-enrollments-page',
  imports: [RouterLink, Alert, Icon, Modal, PlayerAvatar],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './enrollments-page.html',
  styleUrl: './enrollments-page.scss',
})
export class EnrollmentsPage {
  private readonly api = inject(TournamentsApi);
  private readonly toast = inject(ToastService);
  private readonly matchesApi = inject(MatchesApi);
  protected readonly auth = inject(AuthService);

  readonly id = input.required<string>();

  protected readonly resource = httpResource<AdminTournamentDetail>(() => `${ADMIN_TOURNAMENTS_URL}/${this.id()}`);
  protected readonly t = linkedSignal<AdminTournamentDetail | undefined, AdminTournamentDetail | undefined>({
    source: () => (this.resource.hasValue() ? this.resource.value() : undefined),
    computation: (value, previous) => value ?? previous?.value,
  });
  protected readonly loadError = computed(() => (this.resource.error() ? toFriendlyError(this.resource.error()) : null));
  protected readonly canEdit = computed(() => this.t()?.allowedActions.enroll ?? false);
  protected readonly canRetire = computed(() => this.t()?.allowedActions.retirePlayers ?? false);

  // ── Retiro con el torneo en curso ──
  protected readonly retiring = signal<Enrollment | null>(null);
  protected readonly retirePreview = signal<RetirementPreview | null>(null);
  protected readonly retireReason = signal('');
  protected readonly handicap = computed(() => this.t()?.config.rules.handicap ?? false);
  protected readonly enrolledIds = computed(() => new Set(this.t()?.enrollments.map((e) => e.player.id) ?? []));

  // ── Búsqueda de jugadores ──
  protected readonly searchText = signal('');
  private readonly search = signal('');
  private timer: ReturnType<typeof setTimeout> | undefined;
  protected readonly candidates = httpResource<Page<AdminPlayer>>(() =>
    this.canEdit()
      ? { url: `${environment.apiUrl}/admin/players`, params: filtersToParams({ search: this.search(), limit: 8 }) }
      : undefined,
  );
  protected readonly candidateList = computed(() => (this.candidates.hasValue() ? (this.candidates.value()?.items ?? []) : []));

  protected readonly busyId = signal<number | null>(null);
  protected readonly statusLabels = STATUS_LABELS;
  protected readonly statusBadge = STATUS_BADGE;
  protected readonly dateRange = formatDateRange;

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.timer));
  }

  protected onSearch(event: Event) {
    const value = (event.target as HTMLInputElement).value;
    this.searchText.set(value);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.search.set(value.trim()), 300);
  }

  protected enroll(player: AdminPlayer) {
    return this.mutate(player.id, () => this.api.enroll(this.t()!.id, player.id), `${player.name} inscrito.`);
  }

  protected withdraw(e: Enrollment) {
    return this.mutate(e.player.id, () => this.api.withdraw(this.t()!.id, e.id), `${e.player.name} retirado del torneo.`);
  }

  protected async openRetire(e: Enrollment) {
    this.retireReason.set('');
    this.retirePreview.set(null);
    this.retiring.set(e);
    try {
      this.retirePreview.set(await this.matchesApi.retirePreview(this.t()!.id, e.id));
    } catch (err) {
      this.retiring.set(null);
      this.toast.error(toFriendlyError(err).message);
    }
  }

  protected async confirmRetire() {
    const e = this.retiring()!;
    if (this.retireReason().trim().length < 3) {
      this.toast.error('Escribe el motivo del retiro.');
      return;
    }
    this.busyId.set(e.player.id);
    try {
      await this.matchesApi.retire(this.t()!.id, e.id, this.retireReason().trim());
      this.toast.success(`${e.player.name} se retiró del torneo.`);
      this.retiring.set(null);
      this.resource.reload();
    } catch (err) {
      this.toast.error(toFriendlyError(err).message);
    } finally {
      this.busyId.set(null);
    }
  }

  protected updateField(e: Enrollment, field: 'seed' | 'targetPoints', event: Event) {
    const input = event.target as HTMLInputElement;
    const raw = input.value.trim();
    const value = raw === '' ? null : Math.trunc(Number(raw));
    if (value !== null && (!Number.isFinite(value) || value < 1)) {
      input.value = String(e[field] ?? '');
      this.toast.error('Escribe un número entero mayor que 0, o déjalo vacío.');
      return;
    }
    if (value === e[field]) return;
    void this.mutate(
      e.player.id,
      () => this.api.updateEnrollment(this.t()!.id, e.id, { [field]: value }),
      field === 'seed'
        ? value ? `${e.player.name}: cabeza de serie ${value}.` : `${e.player.name} ya no es cabeza de serie.`
        : value ? `${e.player.name}: distancia propia ${value}.` : `${e.player.name} usa la distancia del torneo.`,
      () => (input.value = String(e[field] ?? '')), // si falla (p. ej. siembra repetida), se revierte
    );
  }

  private async mutate(
    playerId: number,
    action: () => Promise<EnrollmentChange>,
    success: string,
    onError?: () => void,
  ) {
    this.busyId.set(playerId);
    try {
      const result = await action();
      this.toast.success(success);
      if (result.fixtureDiscarded) {
        this.toast.info('El fixture generado se descartó por el cambio; el super admin debe generarlo de nuevo.');
      }
      this.resource.reload();
    } catch (err) {
      onError?.();
      const friendly = toFriendlyError(err);
      this.toast.error([friendly.message, ...friendly.details].join(' '));
    } finally {
      this.busyId.set(null);
    }
  }
}
