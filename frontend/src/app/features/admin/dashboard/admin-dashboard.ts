import { httpResource } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { toFriendlyError } from '../../../core/api/api-error';
import type { AdminTournamentDetail, Page, TournamentMatch, TournamentSummary } from '../../../core/api/api.types';
import { AuthService } from '../../../core/auth/auth.service';
import { ToastService } from '../../../core/ui/toast.service';
import { Icon } from '../../../shared/icon/icon';
import { Modal } from '../../../shared/modal/modal';
import { PlayerAvatar } from '../../../shared/player-avatar/player-avatar';
import { MatchesApi } from '../../matches/matches-api';
import { STATUS_BADGE, STATUS_LABELS, formatDateRange } from '../../tournaments/tournament-labels';
import { ADMIN_TOURNAMENTS_URL, TOURNAMENTS_URL } from '../../tournaments/tournaments-api';

interface TableSlot {
  tableNumber: number;
  venueName?: string | null;
  match: TournamentMatch | null;
}

interface VenueTableGroup {
  venueName: string;
  tables: TableSlot[];
}

@Component({
  selector: 'app-admin-dashboard',
  imports: [RouterLink, Icon, Modal, PlayerAvatar],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './admin-dashboard.html',
  styleUrl: './admin-dashboard.scss',
})
export class AdminDashboard {
  private readonly toast = inject(ToastService);
  private readonly matchesApi = inject(MatchesApi);
  protected readonly auth = inject(AuthService);

  protected readonly statusBadge = STATUS_BADGE;
  protected readonly statusLabels = STATUS_LABELS;
  protected readonly dateRange = formatDateRange;

  // ── Lista de torneos para seleccionar ──
  protected readonly tournamentsResource = httpResource<Page<TournamentSummary>>(() => ({
    url: TOURNAMENTS_URL,
    params: { limit: 50 },
  }));

  protected readonly tournaments = computed(() => {
    if (!this.tournamentsResource.hasValue()) return [];
    return this.tournamentsResource.value()?.items ?? [];
  });

  // Torneo seleccionado: por defecto el primer EN_CURSO o PROGRAMADO, o el primero de la lista
  protected readonly selectedTournamentId = signal<number | null>(null);

  constructor() {
    effect(() => {
      const list = this.tournaments();
      if (!list.length) return;
      if (this.selectedTournamentId() !== null) return;
      const active = list.find((t) => t.status === 'EN_CURSO') ??
        list.find((t) => t.status === 'PROGRAMADO') ??
        list[0];
      if (active) this.selectedTournamentId.set(active.id);
    });
  }

  // ── Detalle del torneo seleccionado ──
  /** Detalle del panel (incluye datos privados como la foto de la planilla). */
  protected readonly detailResource = httpResource<AdminTournamentDetail>(() => {
    const id = this.selectedTournamentId();
    return id ? `${ADMIN_TOURNAMENTS_URL}/${id}` : undefined;
  });

  protected readonly tournament = computed(() => {
    if (!this.detailResource.hasValue()) return null;
    return this.detailResource.value() ?? null;
  });

  protected readonly busy = signal(false);

  // ── Todas las partidas del torneo ──
  protected readonly allMatches = computed<TournamentMatch[]>(() => {
    const t = this.tournament();
    if (!t) return [];
    const list: TournamentMatch[] = [];
    for (const phase of t.phases) {
      for (const m of phase.matches) {
        list.push(m);
      }
    }
    return list;
  });

  // ── Métricas ──
  protected readonly liveMatches = computed(() =>
    this.allMatches().filter((m) => m.status === 'EN_JUEGO'),
  );

  protected readonly pendingMatches = computed(() =>
    this.allMatches().filter((m) => m.status === 'PENDIENTE'),
  );

  protected readonly finishedMatches = computed(() =>
    this.allMatches().filter((m) => m.status === 'FINALIZADA'),
  );

  /** Partidas pendientes donde ya se conocen ambos jugadores (listas para llamar) */
  protected readonly readyToPlayMatches = computed(() =>
    this.pendingMatches().filter((m) => m.a.player !== null && m.b.player !== null),
  );

  // ── Monitor de Mesas agrupado por Sede ──
  protected readonly tableGroups = computed<VenueTableGroup[]>(() => {
    const t = this.tournament();
    const live = this.liveMatches();
    if (!t) return [];

    const venues = t.venues;
    if (venues && venues.length > 0) {
      return venues.map((v) => {
        const slots: TableSlot[] = [];
        const count = v.tableCount || 4;
        for (let i = 1; i <= count; i++) {
          const match = live.find(
            (m) =>
              m.tableNumber === i &&
              // Misma regla que el backend: sede sin distinguir mayúsculas; sin sede = la única sede
              (m.venueName ? m.venueName.toLocaleLowerCase('es') === v.name.toLocaleLowerCase('es') : venues.length === 1),
          ) ?? null;
          slots.push({ tableNumber: i, venueName: v.name, match });
        }
        return { venueName: v.name, tables: slots };
      });
    }

    // Si no hay sedes explícitas, detectar las mesas ocupadas o mostrar por defecto 6 mesas
    const maxTable = Math.max(6, ...live.map((m) => m.tableNumber ?? 0));
    const slots: TableSlot[] = [];
    for (let i = 1; i <= maxTable; i++) {
      const match = live.find((m) => m.tableNumber === i) ?? null;
      slots.push({ tableNumber: i, venueName: null, match }); // sin sedes configuradas la mesa no lleva sede
    }
    return [{ venueName: t.venue ?? 'Sede Principal', tables: slots }];
  });

  protected readonly totalConfiguredTables = computed(() => {
    return this.tableGroups().reduce((sum, g) => sum + g.tables.length, 0);
  });

  protected readonly occupiedTablesCount = computed(() => {
    return this.liveMatches().length;
  });

  // ── Acciones en vivo ──
  protected selectTournament(event: Event) {
    const target = event.target as HTMLSelectElement;
    const id = Number(target.value);
    if (id) this.selectedTournamentId.set(id);
  }

  /** Partida elegida para una mesa libre: se confirma antes de ponerla en juego. */
  protected readonly pendingCall = signal<{ match: TournamentMatch; tableNumber: number; venueName: string | null } | null>(null);

  protected askToCall(event: Event, tableNumber: number, venueName: string | null) {
    const select = event.target as HTMLSelectElement;
    const match = this.readyToPlayMatches().find((m) => m.id === Number(select.value));
    select.value = '';
    if (match) this.pendingCall.set({ match, tableNumber, venueName });
  }

  protected async confirmCall() {
    const call = this.pendingCall();
    if (!call) return;
    this.busy.set(true);
    try {
      await this.matchesApi.schedule(call.match.id, { tableNumber: call.tableNumber, venueName: call.venueName });
      await this.matchesApi.setStatus(call.match.id, 'EN_JUEGO');
      this.pendingCall.set(null);
      this.toast.success('Partida puesta en juego.');
      this.detailResource.reload();
    } catch (err) {
      const f = toFriendlyError(err);
      this.toast.error(f.message);
    } finally {
      this.busy.set(false);
    }
  }

  protected async returnToPending(matchId: number) {
    this.busy.set(true);
    try {
      await this.matchesApi.setStatus(matchId, 'PENDIENTE');
      this.toast.info('Partida devuelta a pendiente.');
      this.detailResource.reload();
    } catch (err) {
      const f = toFriendlyError(err);
      this.toast.error(f.message);
    } finally {
      this.busy.set(false);
    }
  }

  protected refresh() {
    this.detailResource.reload();
    this.tournamentsResource.reload();
  }
}
