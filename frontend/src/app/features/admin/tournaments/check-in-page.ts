import { httpResource } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { toFriendlyError } from '../../../core/api/api-error';
import type { AdminTournamentDetail, CheckInPreview, CheckInStatus, Enrollment, TournamentShift } from '../../../core/api/api.types';
import { ToastService } from '../../../core/ui/toast.service';
import { Alert } from '../../../shared/alert/alert';
import { Icon } from '../../../shared/icon/icon';
import { Modal } from '../../../shared/modal/modal';
import { PlayerAvatar } from '../../../shared/player-avatar/player-avatar';
import { formatShiftTitle } from '../../matches/match-format';
import { positiveInt } from '../../stats/stats-api';
import { STATUS_BADGE, STATUS_LABELS } from '../../tournaments/tournament-labels';
import { ADMIN_TOURNAMENTS_URL, TournamentsApi } from '../../tournaments/tournaments-api';
import { ShiftDrawPanel } from './shift-draw-panel';

type Filter = 'TODOS' | CheckInStatus;

export const CHECK_IN_LABELS: Record<CheckInStatus, string> = {
  PRESENTE: 'Presente',
  AUSENTE: 'Ausente',
  PENDIENTE: 'Sin confirmar',
};

/** Cambio que necesita confirmación (afecta partidas ya sorteadas). */
interface PendingChange {
  enrollment: Enrollment;
  status: CheckInStatus;
  preview: CheckInPreview | null;
}

/**
 * Check-in del día del torneo (ADMIN, pensada para el celular): por turno, buscar, Presente / Ausente,
 * contador "38/50", "Marcar el resto como ausentes y cerrar" y, después, sortear los grupos del turno.
 * Con grupos ya sorteados, marcar ausente (o deshacerlo) muestra antes qué partidas pasan a W.O.
 * Ruta: /admin/torneos/:id/check-in?turno=
 */
@Component({
  selector: 'app-check-in-page',
  imports: [RouterLink, Alert, Icon, Modal, PlayerAvatar, ShiftDrawPanel],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './check-in-page.html',
  styleUrl: './check-in-page.scss',
})
export class CheckInPage {
  private readonly api = inject(TournamentsApi);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);

  readonly id = input.required<string>();
  /** ?turno= */
  readonly turno = input<string | undefined>();

  protected readonly resource = httpResource<AdminTournamentDetail>(() => `${ADMIN_TOURNAMENTS_URL}/${this.id()}`);
  protected readonly t = linkedSignal<AdminTournamentDetail | undefined, AdminTournamentDetail | undefined>({
    source: () => (this.resource.hasValue() ? this.resource.value() : undefined),
    computation: (value, previous) => value ?? previous?.value,
  });
  protected readonly loadError = computed(() => (this.resource.error() ? toFriendlyError(this.resource.error()) : null));
  protected readonly canCheckIn = computed(() => this.t()?.allowedActions.checkIn ?? false);
  protected readonly statusLabels = STATUS_LABELS;
  protected readonly statusBadge = STATUS_BADGE;
  protected readonly labels = CHECK_IN_LABELS;
  protected readonly shiftTitle = formatShiftTitle;

  // ── Turno ──
  protected readonly shifts = computed(() => this.t()?.shifts ?? []);
  protected readonly hasShifts = computed(() => this.shifts().length > 0);
  /** El del query param; si no, el primero con el check-in abierto (o el primero). */
  protected readonly shift = computed<TournamentShift | null>(() => {
    const list = this.shifts();
    const wanted = positiveInt(this.turno());
    return list.find((s) => s.id === wanted) ?? list.find((s) => !s.checkInClosedAt) ?? list[0] ?? null;
  });

  protected pickShift(event: Event) {
    const turno = (event.target as HTMLSelectElement).value;
    void this.router.navigate([], { queryParams: { turno }, replaceUrl: true });
  }

  // ── Lista ──
  protected readonly search = signal('');
  protected readonly filter = signal<Filter>('TODOS');
  /** Inscritos del turno (o del torneo, sin turnos), por nombre. */
  private readonly roster = computed(() => {
    const list = this.t()?.enrollments ?? [];
    const s = this.shift();
    return list
      .filter((e) => !this.hasShifts() || e.shiftId === s?.id)
      .sort((a, b) => a.player.name.localeCompare(b.player.name, 'es'));
  });
  protected readonly active = computed(() => this.roster().filter((e) => !e.withdrawnAt));
  protected readonly counts = computed(() => {
    const list = this.active();
    return {
      total: list.length,
      present: list.filter((e) => e.checkInStatus === 'PRESENTE').length,
      absent: list.filter((e) => e.checkInStatus === 'AUSENTE').length,
      pending: list.filter((e) => e.checkInStatus === 'PENDIENTE').length,
    };
  });
  protected readonly progress = computed(() => {
    const c = this.counts();
    return c.total ? Math.round(((c.present + c.absent) / c.total) * 100) : 0;
  });
  protected readonly visible = computed(() => {
    const words = normalize(this.search()).split(/\s+/).filter(Boolean);
    const f = this.filter();
    return this.roster().filter(
      (e) =>
        (f === 'TODOS' || (!e.withdrawnAt && e.checkInStatus === f)) &&
        words.every((w) => normalize(`${e.player.name} ${e.player.city}`).includes(w)),
    );
  });
  protected readonly filters: { value: Filter; label: string }[] = [
    { value: 'TODOS', label: 'Todos' },
    { value: 'PENDIENTE', label: 'Sin confirmar' },
    { value: 'PRESENTE', label: 'Presentes' },
    { value: 'AUSENTE', label: 'Ausentes' },
  ];

  /** Grupos ya armados: los cambios con ausentes tocan partidas y se confirman con vista previa. */
  protected readonly drawn = computed(() => {
    const t = this.t();
    if (!t) return false;
    return this.hasShifts() ? !!this.shift()?.groupsDrawnAt : t.hasFixture;
  });
  protected readonly closed = computed(() => !!this.shift()?.checkInClosedAt);

  // ── Cambios ──
  protected readonly busyId = signal<number | null>(null);
  protected readonly confirming = signal<PendingChange | null>(null);

  protected async mark(e: Enrollment, status: CheckInStatus) {
    if (e.checkInStatus === status || this.busyId() !== null) return;
    const touchesMatches = this.drawn() && (status === 'AUSENTE' || e.checkInStatus === 'AUSENTE');
    if (!touchesMatches) return this.apply(e, status);
    this.confirming.set({ enrollment: e, status, preview: null });
    try {
      const preview = await this.api.checkInPreview(this.t()!.id, e.id, status);
      // Sin partidas que cambien (p. ej. ausente sin grupo): no hace falta preguntar
      if (!preview.walkovers.length && !preview.restored.length) {
        this.confirming.set(null);
        return this.apply(e, status);
      }
      this.confirming.update((c) => (c ? { ...c, preview } : c));
    } catch (err) {
      this.confirming.set(null);
      this.toast.error(toFriendlyError(err).message);
    }
  }

  protected async confirm() {
    const c = this.confirming();
    if (!c) return;
    this.confirming.set(null);
    await this.apply(c.enrollment, c.status);
  }

  private async apply(e: Enrollment, status: CheckInStatus) {
    this.busyId.set(e.id);
    try {
      const result = await this.api.setCheckIn(this.t()!.id, e.id, status);
      this.resource.set(result);
      const text =
        status === 'PRESENTE' ? `${e.player.name}: presente.` : status === 'AUSENTE' ? `${e.player.name}: ausente.` : `${e.player.name}: sin confirmar.`;
      this.toast.success(result.changedMatches ? `${text} ${result.changedMatches} ${result.changedMatches === 1 ? 'partida cambió' : 'partidas cambiaron'}.` : text);
    } catch (err) {
      const friendly = toFriendlyError(err);
      this.toast.error([friendly.message, ...friendly.details].join(' '));
    } finally {
      this.busyId.set(null);
    }
  }

  // ── Cerrar / reabrir ──
  protected readonly closing = signal(false);
  protected readonly closePreview = signal<CheckInPreview | null>(null);
  protected readonly closeBusy = signal(false);

  protected async askClose() {
    this.closePreview.set(null);
    this.closing.set(true);
    try {
      this.closePreview.set(await this.api.closeCheckInPreview(this.t()!.id, this.shift()?.id ?? null));
    } catch (err) {
      this.closing.set(false);
      this.toast.error(toFriendlyError(err).message);
    }
  }

  protected async close() {
    this.closeBusy.set(true);
    try {
      const result = await this.api.closeCheckIn(this.t()!.id, this.shift()?.id ?? null);
      this.resource.set(result);
      this.closing.set(false);
      this.toast.success(this.hasShifts() ? 'Check-in del turno cerrado.' : 'Check-in cerrado.');
    } catch (err) {
      this.toast.error(toFriendlyError(err).message);
    } finally {
      this.closeBusy.set(false);
    }
  }

  protected async reopen() {
    const s = this.shift();
    if (!s) return;
    this.closeBusy.set(true);
    try {
      this.resource.set(await this.api.reopenCheckIn(this.t()!.id, s.id));
      this.toast.success('Check-in reabierto. Los ausentes siguen ausentes: cámbialos uno por uno si llegan.');
    } catch (err) {
      this.toast.error(toFriendlyError(err).message);
    } finally {
      this.closeBusy.set(false);
    }
  }
}

function normalize(text: string): string {
  return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
}
