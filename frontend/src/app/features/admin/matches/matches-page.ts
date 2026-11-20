import { httpResource } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { toFriendlyError } from '../../../core/api/api-error';
import type { AdminTournamentDetail, MatchStatus, TournamentMatch, UnresolvedTie } from '../../../core/api/api.types';
import { ToastService } from '../../../core/ui/toast.service';
import { Alert } from '../../../shared/alert/alert';
import { Icon } from '../../../shared/icon/icon';
import { Modal } from '../../../shared/modal/modal';
import { MatchesApi } from '../../matches/matches-api';
import { fromLocalInput, toLocalInput } from '../../matches/match-format';
import { STATUS_BADGE, STATUS_LABELS } from '../../tournaments/tournament-labels';
import { ADMIN_TOURNAMENTS_URL } from '../../tournaments/tournaments-api';
import { MatchCard } from '../../tournaments/ui/match-card';
import { AutoBracketCard } from './auto-bracket-card';

const STATUS_PARAM: Record<string, MatchStatus> = { pendientes: 'PENDIENTE', 'en-juego': 'EN_JUEGO', finalizadas: 'FINALIZADA' };

/**
 * Partidas de un torneo (ADMIN+): filtros (fase, grupo, estado, mesa) en la URL, programación,
 * en juego, acceso a la carga de resultados y desempates manuales. Filtra en el cliente sobre el
 * detalle ya cargado: en el celular es instantáneo.
 */
@Component({
  selector: 'app-matches-page',
  imports: [RouterLink, Alert, Icon, Modal, MatchCard, AutoBracketCard],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './matches-page.html',
  styleUrl: './matches-page.scss',
})
export class MatchesPage {
  private readonly api = inject(MatchesApi);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);

  readonly id = input.required<string>();
  // Filtros (query params)
  readonly fase = input<string>();
  readonly grupo = input<string>();
  readonly estado = input<string>();
  readonly mesa = input<string>();

  protected readonly resource = httpResource<AdminTournamentDetail>(() => `${ADMIN_TOURNAMENTS_URL}/${this.id()}`);
  protected readonly t = linkedSignal<AdminTournamentDetail | undefined, AdminTournamentDetail | undefined>({
    source: () => (this.resource.hasValue() ? this.resource.value() : undefined),
    computation: (value, previous) => value ?? previous?.value,
  });
  protected readonly loadError = computed(() => (this.resource.error() ? toFriendlyError(this.resource.error()) : null));

  protected readonly statusLabels = STATUS_LABELS;
  protected readonly statusBadge = STATUS_BADGE;
  protected readonly statusFilters = [
    { label: 'Todas', value: null },
    { label: 'Pendientes', value: 'pendientes' },
    { label: 'En juego', value: 'en-juego' },
    { label: 'Finalizadas', value: 'finalizadas' },
  ];

  protected readonly canResults = computed(() => this.t()?.allowedActions.enterResults ?? false);
  protected readonly canSchedule = computed(() => this.t()?.allowedActions.scheduleMatches ?? false);
  protected readonly phase = computed(() => {
    const phases = this.t()?.phases ?? [];
    return phases.find((p) => p.order === Number(this.fase())) ?? null;
  });
  protected readonly tables = computed(() =>
    [...new Set((this.t()?.phases ?? []).flatMap((p) => p.matches).map((m) => m.tableNumber).filter((n): n is number => n !== null))].sort((a, b) => a - b),
  );

  protected readonly matches = computed(() => {
    const t = this.t();
    if (!t) return [];
    const status = STATUS_PARAM[this.estado() ?? ''];
    const group = Number(this.grupo()) || null;
    const table = Number(this.mesa()) || null;
    const phase = this.phase();
    return t.phases
      .filter((p) => !phase || p.id === phase.id)
      .flatMap((p) => p.matches.map((m) => ({ m, phaseName: p.name, phaseOrder: p.order })))
      .filter(({ m }) => (!status || m.status === status) && (!group || m.groupId === group) && (!table || m.tableNumber === table))
      // En juego primero; luego por fase y número
      .sort((x, y) => Number(y.m.status === 'EN_JUEGO') - Number(x.m.status === 'EN_JUEGO'));
  });

  /**
   * Aviso informativo (también con "los que clasifiquen"): cuántas partidas de grupos faltan para que se definan los cruces del cuadro.
   * Null si no aplica (el torneo no tiene una fase de grupos antes de la eliminación).
   */
  protected readonly groupPhaseProgress = computed(() => {
    const t = this.t();
    if (!t) return null;
    const phases = t.phases;
    const elimPhase = phases.find((p) => p.type === 'ELIMINACION');
    if (!elimPhase) return null;
    const prevPhase = phases.find((p) => p.order === elimPhase.order - 1 && p.type === 'GRUPOS');
    if (!prevPhase) return null;
    const done = prevPhase.matches.filter((m) => m.status === 'FINALIZADA').length;
    const total = prevPhase.matches.length;
    const complete = done === total && total > 0;
    return { done, total, complete, prevPhaseName: prevPhase.name, elimPhaseName: elimPhase.name };
  });

  protected readonly played = computed(() => {
    const all = (this.t()?.phases ?? []).flatMap((p) => p.matches);
    return { done: all.filter((m) => m.status === 'FINALIZADA').length, total: all.length };
  });

  protected readonly busyId = signal<number | null>(null);

  // ── Programar ──
  protected readonly scheduling = signal<TournamentMatch | null>(null);
  protected readonly scheduleAt = signal('');
  protected readonly scheduleTable = signal('');
  protected readonly scheduleVenue = signal('');
  /** Sedes configuradas del torneo (la mesa se programa dentro de una sede). */
  protected readonly venues = computed(() => this.t()?.venues ?? []);

  // ── Desempate manual ──
  protected readonly tie = signal<UnresolvedTie | null>(null);
  protected readonly tieOrder = signal<{ id: number; name: string }[]>([]);
  protected readonly tieNote = signal('');

  protected setFilter(key: 'fase' | 'grupo' | 'estado' | 'mesa', value: string | null) {
    const params: Record<string, string | null> = { [key]: value || null };
    if (key === 'fase') params['grupo'] = null; // el grupo depende de la fase
    void this.router.navigate([], { queryParams: params, queryParamsHandling: 'merge', replaceUrl: true });
  }

  protected tieNames(tie: UnresolvedTie) {
    return tie.players.map((p) => p.name).join(', ');
  }
  protected currentUrl() {
    return this.router.url;
  }

  /**
   * Se puede poner en juego si ya se saben los dos jugadores. Las partidas del cuadro que salen de
   * la fase de grupos no tienen jugadores hasta que esa fase termina: el bloqueo lo da el backend.
   */
  protected canStart(m: TournamentMatch) {
    return this.canResults() && m.status === 'PENDIENTE' && !!m.a.player && !!m.b.player;
  }

  protected async toggleLive(m: TournamentMatch) {
    const live = m.status === 'EN_JUEGO';
    await this.mutate(m.id, () => this.api.setStatus(m.id, live ? 'PENDIENTE' : 'EN_JUEGO'), live ? `P${m.order} volvió a pendiente.` : `P${m.order} en juego.`);
  }

  protected openSchedule(m: TournamentMatch) {
    this.scheduleAt.set(toLocalInput(m.scheduledAt));
    this.scheduleTable.set(m.tableNumber ? String(m.tableNumber) : '');
    const venues = this.venues();
    this.scheduleVenue.set(m.venueName ?? (venues.length === 1 ? venues[0].name : ''));
    this.scheduling.set(m);
  }

  protected async saveSchedule() {
    const m = this.scheduling()!;
    const table = this.scheduleTable().trim();
    const tableNumber = table === '' ? null : Math.trunc(Number(table));
    if (tableNumber !== null && (!Number.isFinite(tableNumber) || tableNumber < 1)) {
      this.toast.error('La mesa debe ser un número mayor que 0.');
      return;
    }
    const ok = await this.mutate(
      m.id,
      () =>
        this.api.schedule(m.id, {
          scheduledAt: fromLocalInput(this.scheduleAt()),
          tableNumber,
          ...(this.venues().length ? { venueName: this.scheduleVenue() || null } : {}),
        }),
      `P${m.order} programada.`,
    );
    if (ok) this.scheduling.set(null);
  }

  protected openTie(tie: UnresolvedTie) {
    this.tieOrder.set([...tie.players]);
    this.tieNote.set('');
    this.tie.set(tie);
  }

  protected moveTie(index: number, delta: -1 | 1) {
    this.tieOrder.update((list) => {
      const next = [...list];
      const target = index + delta;
      if (target < 0 || target >= next.length) return list;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  protected tiePlace(tie: UnresolvedTie) {
    if (tie.groupId === null) return 'Ranking de clasificados (entre grupos)';
    const group = this.t()?.phases.flatMap((p) => p.groups).find((g) => g.id === tie.groupId);
    return group?.name ?? 'Grupo';
  }

  protected async saveTie() {
    const tie = this.tie()!;
    if (this.tieNote().trim().length < 3) {
      this.toast.error('Explica cómo se resolvió el empate (sorteo, partida extra…).');
      return;
    }
    const ok = await this.mutate(
      -1,
      () => this.api.resolveTie(this.t()!.id, {
        phaseId: tie.phaseId,
        groupId: tie.groupId,
        playerIds: this.tieOrder().map((p) => p.id),
        note: this.tieNote().trim(),
      }),
      'Orden del empate guardado.',
    );
    if (ok) this.tie.set(null);
  }

  private async mutate(id: number, action: () => Promise<unknown>, success: string): Promise<boolean> {
    this.busyId.set(id);
    try {
      await action();
      this.toast.success(success);
      this.resource.reload();
      return true;
    } catch (err) {
      this.toast.error(toFriendlyError(err).message);
      return false;
    } finally {
      this.busyId.set(null);
    }
  }
}
