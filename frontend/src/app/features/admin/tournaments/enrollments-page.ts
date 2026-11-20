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
import type { AdminPlayer, AdminTournamentDetail, Enrollment, Page, PlayerCategory, RetirementPreview } from '../../../core/api/api.types';
import { AuthService } from '../../../core/auth/auth.service';
import { ToastService } from '../../../core/ui/toast.service';
import { Alert } from '../../../shared/alert/alert';
import { Icon } from '../../../shared/icon/icon';
import { Modal } from '../../../shared/modal/modal';
import { MatchesApi } from '../../matches/matches-api';
import { formatDateTime } from '../../matches/match-format';
import { PlayerAvatar } from '../../../shared/player-avatar/player-avatar';
import {
  CATEGORY_LABELS,
  CategoryBadge,
  DEFAULT_CATEGORY_DISTANCES,
  PLAYER_CATEGORIES,
  isPlayerCategory,
} from '../../../shared/player-category/player-category';
import { filtersToParams } from '../../players/players-api';
import { STATUS_BADGE, STATUS_LABELS, formatDateRange } from '../../tournaments/tournament-labels';
import { ADMIN_TOURNAMENTS_URL, type EnrollmentChange, TournamentsApi } from '../../tournaments/tournaments-api';
import { ShiftDrawPanel } from './shift-draw-panel';

/**
 * Inscripciones de un torneo (ADMIN y SUPER_ADMIN): buscar jugadores, inscribir,
 * siembra (cabeza de serie) y retirar. Solo con el torneo en BORRADOR.
 * Con hándicap: cada inscrito tiene su categoría y su distancia sale de la tabla del torneo (la categoría
 * se elige o confirma al inscribir y se puede cambiar mientras ese jugador no haya jugado).
 * Con el torneo EN CURSO: retirar a un jugador (sus partidas pendientes las gana el rival).
 * Con turnos: cada inscrito tiene su turno, se inscribe también PROGRAMADO/EN CURSO en turnos sin
 * sortear, y cada turno se sortea aquí (ShiftDrawPanel).
 */
@Component({
  selector: 'app-enrollments-page',
  imports: [RouterLink, Alert, Icon, Modal, PlayerAvatar, ShiftDrawPanel, CategoryBadge],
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

  // ── Hándicap por categoría ──
  protected readonly categories = PLAYER_CATEGORIES;
  protected readonly distances = computed(() => this.t()?.categoryDistances ?? DEFAULT_CATEGORY_DISTANCES);
  protected readonly canChangeCategory = computed(() => this.t()?.allowedActions.changeCategory ?? false);
  /** Categoría elegida para inscribir a cada candidato (por defecto, la de su ficha). */
  private readonly pickedCategory = signal<Record<number, PlayerCategory>>({});
  protected categoryOption(c: PlayerCategory) {
    return `${CATEGORY_LABELS[c]} · ${this.distances()[c]}`;
  }
  protected candidateCategory(p: AdminPlayer): PlayerCategory | null {
    return this.pickedCategory()[p.id] ?? p.category ?? null;
  }
  protected pickCategory(p: AdminPlayer, event: Event) {
    const value = (event.target as HTMLSelectElement).value;
    if (isPlayerCategory(value)) this.pickedCategory.update((m) => ({ ...m, [p.id]: value }));
  }
  protected readonly enrolledIds = computed(() => new Set(this.t()?.enrollments.map((e) => e.player.id) ?? []));

  // ── Turnos ──
  protected readonly shifts = computed(() => this.t()?.shifts ?? []);
  protected readonly hasShifts = computed(() => this.shifts().length > 0);
  /** Turnos sin sortear: los únicos donde se puede inscribir o mover gente. */
  protected readonly openShifts = computed(() => this.shifts().filter((s) => !s.groupsDrawnAt));
  protected readonly enrollShiftId = linkedSignal<number | null>(() => this.openShifts()[0]?.id ?? null);
  /** Filtro de la tabla: un turno, 0 = sin turno, null = todos. */
  protected readonly shiftFilter = signal<number | null>(null);
  protected readonly visibleEnrollments = computed(() => {
    const list = this.t()?.enrollments ?? [];
    const f = this.shiftFilter();
    return f === null ? list : list.filter((e) => (e.shiftId ?? 0) === f);
  });
  protected readonly shiftShort = formatDateTime;

  protected shiftLabel(id: number | null): string {
    const s = this.shifts().find((x) => x.id === id);
    return s ? formatDateTime(s.startsAt) : 'Sin turno';
  }

  /** Con turnos, solo se tocan inscripciones de turnos sin sortear. */
  protected editable(e: Enrollment): boolean {
    if (!this.canEdit()) return false;
    if (!this.hasShifts() || e.shiftId === null) return true;
    return this.openShifts().some((s) => s.id === e.shiftId);
  }

  protected changeShift(e: Enrollment, event: Event) {
    const select = event.target as HTMLSelectElement;
    const shiftId = Number(select.value) || null;
    if (!shiftId || shiftId === e.shiftId) return;
    void this.mutate(
      e.player.id,
      () => this.api.updateEnrollment(this.t()!.id, e.id, { shiftId }),
      `${e.player.name} pasa al turno del ${this.shiftLabel(shiftId)}.`,
      () => (select.value = String(e.shiftId ?? '')),
    );
  }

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
    const shiftId = this.hasShifts() ? this.enrollShiftId() : null;
    if (this.hasShifts() && !shiftId) {
      this.toast.error('Elige el turno en el que vas a inscribir.');
      return;
    }
    const category = this.handicap() ? this.candidateCategory(player) : null;
    if (this.handicap() && !category) {
      this.toast.error(`Elige la categoría de ${player.name}: con hándicap define su distancia.`);
      return;
    }
    const where = shiftId ? ` en el turno del ${this.shiftLabel(shiftId)}` : '';
    const how = category ? ` (${this.categoryOption(category)})` : '';
    return this.mutate(
      player.id,
      () => this.api.enroll(this.t()!.id, player.id, { ...(shiftId ? { shiftId } : {}), ...(category ? { category } : {}) }),
      `${player.name} inscrito${where}${how}.`,
    );
  }

  /** Por qué no se puede cambiar la categoría de un inscrito (null = sí se puede). */
  protected categoryLock(e: Enrollment): string | null {
    if (e.hasPlayed) return 'Ya jugó en este torneo: su categoría queda fija.';
    if (!this.canChangeCategory()) return 'El torneo ya terminó.';
    return null;
  }

  protected changeCategory(e: Enrollment, event: Event) {
    const select = event.target as HTMLSelectElement;
    const category = select.value;
    if (!isPlayerCategory(category) || category === e.category) return;
    void this.mutate(
      e.player.id,
      () => this.api.changeCategory(this.t()!.id, e.id, category),
      `${e.player.name}: ${this.categoryOption(category)}.`,
      () => (select.value = e.category ?? ''),
    );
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

  protected updateField(e: Enrollment, field: 'seed', event: Event) {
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
      value ? `${e.player.name}: cabeza de serie ${value}.` : `${e.player.name} ya no es cabeza de serie.`,
      () => (input.value = String(e[field] ?? '')), // si falla (p. ej. siembra repetida), se revierte
    );
  }

  private async mutate(
    playerId: number,
    action: () => Promise<Pick<EnrollmentChange, 'fixtureDiscarded'> | AdminTournamentDetail>,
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
