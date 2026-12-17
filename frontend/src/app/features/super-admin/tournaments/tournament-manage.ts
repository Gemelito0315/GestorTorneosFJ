import { httpResource } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, effect, inject, input, linkedSignal, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { toFriendlyError } from '../../../core/api/api-error';
import type {
  AdminTournamentDetail,
  ConfigValidation,
  TournamentConfig,
  TournamentGroup,
  TournamentStatus,
  TournamentVenue,
} from '../../../core/api/api.types';
import { ToastService } from '../../../core/ui/toast.service';
import { Alert } from '../../../shared/alert/alert';
import { Icon } from '../../../shared/icon/icon';
import { Modal } from '../../../shared/modal/modal';
import {
  STATUS_BADGE,
  STATUS_LABELS,
  TRANSITION_LABELS,
  formatDate,
  formatDateRange,
} from '../../tournaments/tournament-labels';
import { ADMIN_TOURNAMENTS_URL, TournamentsApi } from '../../tournaments/tournaments-api';
import { PhaseView } from '../../tournaments/ui/phase-view';
import { CoverPicker } from '../../tournaments/ui/cover-picker';
import { VenuesEditor, namedVenues } from '../../tournaments/ui/venues-editor';
import { FormatEditor } from './format-editor/format-editor';
import { CategoryDistancesCard } from './category-distances-card';
import { ShiftsEditor } from './shifts-editor';

type Tab = 'resumen' | 'datos' | 'formato' | 'fixture';

interface Confirmation {
  title: string;
  message: string;
  confirmLabel: string;
  danger: boolean;
  run: () => Promise<unknown>;
}

/** Gestión de un torneo (SUPER_ADMIN): estado, datos, formato y fixture. */
@Component({
  selector: 'app-tournament-manage',
  imports: [ReactiveFormsModule, RouterLink, Alert, Icon, Modal, PhaseView, FormatEditor, CoverPicker, VenuesEditor, ShiftsEditor, CategoryDistancesCard],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './tournament-manage.html',
  styleUrl: './tournament-manage.scss',
})
export class TournamentManage {
  private readonly api = inject(TournamentsApi);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);

  readonly id = input.required<string>();

  protected readonly tabs: { id: Tab; label: string }[] = [
    { id: 'resumen', label: 'Resumen y estado' },
    { id: 'datos', label: 'Datos' },
    { id: 'formato', label: 'Formato' },
    { id: 'fixture', label: 'Fixture' },
  ];
  protected readonly tab = signal<Tab>('resumen');
  protected readonly lifecycle: TournamentStatus[] = ['BORRADOR', 'PROGRAMADO', 'EN_CURSO', 'FINALIZADO'];

  protected readonly resource = httpResource<AdminTournamentDetail>(() => `${ADMIN_TOURNAMENTS_URL}/${this.id()}`);
  protected readonly t = linkedSignal<AdminTournamentDetail | undefined, AdminTournamentDetail | undefined>({
    source: () => (this.resource.hasValue() ? this.resource.value() : undefined),
    computation: (value, previous) => value ?? previous?.value,
  });
  protected readonly loadError = computed(() => (this.resource.error() ? toFriendlyError(this.resource.error()) : null));

  protected readonly statusLabels = { ...STATUS_LABELS, PROGRAMADO: 'Programado (próximo)' };
  protected readonly statusBadge = STATUS_BADGE;
  protected readonly transitionLabels = TRANSITION_LABELS;
  protected readonly dateRange = formatDateRange;
  protected readonly formatDate = formatDate;

  // ── Datos generales ──
  protected readonly infoForm = inject(FormBuilder).nonNullable.group({
    name: ['', [Validators.required, Validators.minLength(3), Validators.maxLength(120)]],
    venue: ['', [Validators.maxLength(120)]],
    startDate: ['', [Validators.required]],
    endDate: [''],
    description: ['', [Validators.maxLength(2000)]],
  });

  // ── Sedes / establecimientos ──
  protected readonly venues = signal<TournamentVenue[]>([]);
  protected readonly venuesDirty = signal(false);

  // ── Foto de portada ──
  protected readonly coverUploading = signal(false);

  // ── Formato (copia editable) ──
  protected readonly draftConfig = linkedSignal<TournamentConfig | null>(() => {
    const t = this.t();
    return t ? structuredClone(t.config) : null;
  });
  protected readonly configValidation = signal<ConfigValidation | null>(null);
  protected readonly configDirty = computed(
    () => JSON.stringify(this.draftConfig()) !== JSON.stringify(this.t()?.config ?? null),
  );

  // ── Fixture ──
  protected readonly fixturePhase = signal(0);
  protected readonly groupsPhase = computed(() => this.t()?.phases.find((p) => p.type === 'GRUPOS') ?? null);
  protected readonly hasShifts = computed(() => (this.t()?.shifts?.length ?? 0) > 0);

  protected readonly busy = signal(false);
  protected readonly confirmation = signal<Confirmation | null>(null);

  constructor() {
    // Rellena el formulario de datos cuando llega (o cambia) el torneo
    effect(() => {
      const t = this.t();
      if (!t) return;
      this.infoForm.reset({
        name: t.name,
        venue: t.venue ?? '',
        startDate: t.startDate,
        endDate: t.endDate ?? '',
        description: t.description ?? '',
      });
      this.venues.set(t.venues ? structuredClone(t.venues) : []);
      this.venuesDirty.set(false);
      if (t.allowedActions.editInfo) this.infoForm.enable();
      else this.infoForm.disable();
    });
  }

  // ── Estado ──
  protected askTransition(to: TournamentStatus) {
    const t = this.t()!;
    const messages: Record<TournamentStatus, string> = {
      BORRADOR: 'El torneo dejará de ser público y podrás volver a editar el formato y las inscripciones.',
      PROGRAMADO:
        t.status === 'BORRADOR'
          ? 'El torneo será público como "próximo". El formato y las inscripciones quedan cerrados.'
          : 'El torneo volverá a "próximo". Solo es posible porque aún no se jugó ninguna partida.',
      EN_CURSO:
        t.status === 'FINALIZADO'
          ? 'El torneo se reabrirá para corregir resultados.'
          : 'El torneo pasa a "en curso": el fixture queda bloqueado.',
      FINALIZADO: 'El torneo quedará en solo lectura.',
    };
    this.confirmation.set({
      title: `${this.transitionLabels[to]}`,
      message: messages[to],
      confirmLabel: this.transitionLabels[to],
      danger: to === 'BORRADOR',
      run: async () => {
        const updated = await this.api.changeStatus(t.id, to);
        this.toast.success(`El torneo ahora está ${STATUS_LABELS[updated.status].toLowerCase()}.`);
      },
    });
  }

  protected askDelete() {
    const t = this.t()!;
    this.confirmation.set({
      title: '¿Eliminar torneo por completo?',
      message:
        `Se eliminará definitivamente "${t.name}" (${t.playerCount} inscritos, ${t.matchCounts.playedMatches} partidas jugadas), ` +
        'junto con sus inscripciones, fases, grupos, partidas, sets, fotos e historial. ' +
        'Los jugadores conservarán su ficha personal, pero su historial en este torneo desaparecerá. Esta acción no se puede deshacer.',
      confirmLabel: 'Eliminar definitivamente',
      danger: true,
      run: async () => {
        await this.api.remove(t.id);
        this.toast.success('Torneo eliminado por completo.');
        await this.router.navigateByUrl('/super-admin/torneos');
      },
    });
  }

  // ── Foto de portada ──
  protected async uploadCover(file: File) {
    if (!this.t()) return;
    this.coverUploading.set(true);
    try {
      const res = await this.api.uploadCover(this.t()!.id, file);
      this.toast.success('Foto de portada actualizada.');
      this.t.update((cur) => (cur ? { ...cur, coverPhotoUrl: res.coverPhotoUrl } : cur));
      this.resource.reload();
    } catch (err) {
      this.showError(err);
    } finally {
      this.coverUploading.set(false);
    }
  }

  protected async removeCover() {
    if (!this.t()) return;
    this.coverUploading.set(true);
    try {
      await this.api.deleteCover(this.t()!.id);
      this.toast.success('Foto de portada eliminada.');
      this.t.update((cur) => (cur ? { ...cur, coverPhotoUrl: null } : cur));
      this.resource.reload();
    } catch (err) {
      this.showError(err);
    } finally {
      this.coverUploading.set(false);
    }
  }

  // ── Datos ──
  protected async saveInfo() {
    if (this.infoForm.invalid) {
      this.infoForm.markAllAsTouched();
      return;
    }
    const v = this.infoForm.getRawValue();
    const venueList = namedVenues(this.venues());
    await this.run(async () => {
      await this.api.update(this.t()!.id, {
        name: v.name.trim(),
        venue: v.venue.trim() || (venueList.length === 1 ? venueList[0].name : null),
        venues: venueList.length ? venueList : null,
        startDate: v.startDate,
        endDate: v.endDate || null,
        description: v.description.trim() || null,
      });
      this.venuesDirty.set(false);
    }, 'Datos guardados.');
  }

  // ── Formato ──
  protected saveConfig() {
    const t = this.t()!;
    const config = this.draftConfig()!;
    const save = () =>
      this.run(async () => {
        const updated = await this.api.update(t.id, { config });
        if (updated.fixtureDiscarded) this.toast.info('El fixture anterior se descartó: genéralo de nuevo.');
      }, 'Formato guardado.');
    if (t.hasFixture) {
      this.confirmation.set({
        title: '¿Guardar el nuevo formato?',
        message: 'Ya hay un fixture generado: se descartará y tendrás que generarlo de nuevo.',
        confirmLabel: 'Guardar y descartar fixture',
        danger: true,
        run: save,
      });
    } else {
      void save();
    }
  }

  protected resetConfig() {
    this.draftConfig.set(structuredClone(this.t()!.config));
  }

  // ── Fixture ──
  protected askGenerate() {
    const t = this.t()!;
    const run = () => this.run(() => this.api.generateFixture(t.id), t.hasFixture ? 'Fixture regenerado.' : 'Fixture generado.');
    if (t.hasFixture) {
      this.confirmation.set({
        title: '¿Regenerar el fixture?',
        message: this.hasShifts()
          ? 'Se borrarán los grupos sorteados de todos los turnos y sus partidas: habrá que volver a sortear cada turno.'
          : 'Se volverán a sortear los grupos (respetando la siembra) y a crear todas las partidas.',
        confirmLabel: 'Regenerar',
        danger: false,
        run,
      });
    } else {
      void run();
    }
  }

  protected askDiscard() {
    this.confirmation.set({
      title: '¿Descartar el fixture?',
      message: 'Se borrarán las fases, grupos y partidas generadas.',
      confirmLabel: 'Descartar',
      danger: true,
      run: () => this.api.discardFixture(this.t()!.id).then(() => this.toast.success('Fixture descartado.')),
    });
  }

  /** Con turnos: solo grupos del mismo turno (entre turnos no se puede mover a nadie). */
  protected otherGroups(group: TournamentGroup): TournamentGroup[] {
    return this.groupsPhase()?.groups.filter((g) => g.id !== group.id && (g.shiftId ?? null) === (group.shiftId ?? null)) ?? [];
  }

  /** Grupos que se pueden ajustar: sin turnos, todos; con turnos, los de turnos que no empezaron. */
  protected readonly adjustableGroups = computed(() => {
    const groups = this.groupsPhase()?.groups ?? [];
    const shifts = this.t()?.shifts ?? [];
    if (!shifts.length) return groups;
    return groups.filter((g) => shifts.some((s) => s.id === g.shiftId && !s.started));
  });

  protected async moveTo(enrollmentId: number, event: Event) {
    const select = event.target as HTMLSelectElement;
    const value = select.value;
    select.value = '';
    if (!value) return;
    const t = this.t()!;
    if (value.startsWith('g:')) {
      await this.run(() => this.api.movePlayer(t.id, enrollmentId, Number(value.slice(2))), 'Jugador movido de grupo.');
    } else if (value.startsWith('p:')) {
      await this.run(() => this.api.swapPlayers(t.id, enrollmentId, Number(value.slice(2))), 'Jugadores intercambiados.');
    }
  }

  // ── Común ──
  protected async confirm() {
    const c = this.confirmation();
    if (!c) return;
    this.busy.set(true);
    try {
      await c.run();
      this.resource.reload();
    } catch (err) {
      this.showError(err);
    } finally {
      this.busy.set(false);
      this.confirmation.set(null);
    }
  }

  private async run(action: () => Promise<unknown>, success: string) {
    this.busy.set(true);
    try {
      await action();
      this.toast.success(success);
      this.resource.reload();
    } catch (err) {
      this.showError(err);
    } finally {
      this.busy.set(false);
    }
  }

  private showError(err: unknown) {
    const friendly = toFriendlyError(err);
    this.toast.error([friendly.message, ...friendly.details].join(' '));
  }
}
