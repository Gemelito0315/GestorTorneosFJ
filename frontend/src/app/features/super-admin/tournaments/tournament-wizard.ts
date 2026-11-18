import { httpResource } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { FriendlyError, toFriendlyError } from '../../../core/api/api-error';
import type { ConfigValidation, TournamentConfig, TournamentTemplate, TournamentVenue } from '../../../core/api/api.types';
import { ToastService } from '../../../core/ui/toast.service';
import { Alert } from '../../../shared/alert/alert';
import { Icon } from '../../../shared/icon/icon';
import { formatDateRange } from '../../tournaments/tournament-labels';
import { TOURNAMENTS_URL, TournamentsApi } from '../../tournaments/tournaments-api';
import { FormatEditor } from './format-editor/format-editor';

const STEPS = ['Datos generales', 'Plantilla', 'Fases', 'Resumen'] as const;

let _venueId = 0;
function nextVenueId(): string { return `sede-${++_venueId}`; }

/** Asistente para crear un torneo: datos → plantilla → ajustar fases → resumen y validación. */
@Component({
  selector: 'app-tournament-wizard',
  imports: [ReactiveFormsModule, RouterLink, Alert, Icon, FormatEditor],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './tournament-wizard.html',
  styleUrl: './tournament-wizard.scss',
})
export class TournamentWizard {
  private readonly api = inject(TournamentsApi);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);

  protected readonly steps = STEPS;
  protected readonly step = signal(0);

  protected readonly info = inject(FormBuilder).nonNullable.group({
    name: ['', [Validators.required, Validators.minLength(3), Validators.maxLength(120)]],
    venue: ['', [Validators.maxLength(120)]],
    startDate: ['', [Validators.required]],
    endDate: [''],
    description: ['', [Validators.maxLength(2000)]],
  });

  // ── Sedes / establecimientos ──
  protected readonly venues = signal<TournamentVenue[]>([]);

  // ── Foto de portada ──
  protected readonly coverFile = signal<File | null>(null);
  protected readonly coverPreview = signal<string | null>(null);

  private readonly templatesResource = httpResource<TournamentTemplate[]>(() => `${TOURNAMENTS_URL}/templates`);
  protected readonly templates = computed(() => (this.templatesResource.hasValue() ? this.templatesResource.value() : []));
  protected readonly templateId = signal<string | null>(null);
  protected readonly config = signal<TournamentConfig | null>(null);
  protected readonly validation = signal<ConfigValidation | null>(null);

  protected readonly saving = signal(false);
  protected readonly error = signal<FriendlyError | null>(null);
  protected readonly dateRange = formatDateRange;

  // ── Sedes ──
  protected addVenue() {
    this.venues.update((v) => [...v, { id: nextVenueId(), name: '', tableCount: 4 }]);
  }

  protected removeVenue(index: number) {
    this.venues.update((v) => v.filter((_, i) => i !== index));
  }

  protected updateVenue(index: number, field: keyof TournamentVenue, value: unknown) {
    this.venues.update((v) =>
      v.map((venue, i) => (i === index ? { ...venue, [field]: value } : venue)),
    );
  }

  // ── Foto de portada ──
  protected onCoverSelected(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    this.coverFile.set(file);
    const reader = new FileReader();
    reader.onload = () => this.coverPreview.set(reader.result as string);
    reader.readAsDataURL(file);
  }

  protected removeCover() {
    this.coverFile.set(null);
    this.coverPreview.set(null);
  }

  protected chooseTemplate(t: TournamentTemplate) {
    this.templateId.set(t.id);
    this.config.set(structuredClone(t.config));
    this.validation.set(null);
  }

  protected canContinue(): boolean {
    switch (this.step()) {
      case 0:
        return this.info.valid && !this.endBeforeStart();
      case 1:
        return this.config() !== null;
      case 2:
        return !!this.validation()?.valid;
      default:
        return true;
    }
  }

  protected next() {
    if (this.step() === 0 && !this.canContinue()) {
      this.info.markAllAsTouched();
      return;
    }
    if (this.canContinue()) this.step.update((s) => Math.min(s + 1, STEPS.length - 1));
  }

  protected back() {
    this.step.update((s) => Math.max(s - 1, 0));
  }

  protected goTo(index: number) {
    // Solo se puede saltar hacia atrás o a pasos ya completados
    if (index <= this.step()) this.step.set(index);
  }

  protected endBeforeStart(): boolean {
    const { startDate, endDate } = this.info.getRawValue();
    return !!endDate && !!startDate && endDate < startDate;
  }

  protected invalid(control: keyof typeof this.info.controls) {
    const c = this.info.controls[control];
    return c.invalid && c.touched;
  }

  protected totalTables(): number {
    return this.venues().reduce((sum, v) => sum + (v.tableCount || 0), 0);
  }

  protected async create() {
    const config = this.config();
    if (!config) return;
    this.saving.set(true);
    this.error.set(null);
    try {
      const v = this.info.getRawValue();
      const venueList = this.venues().filter((s) => s.name.trim());
      const created = await this.api.create(
        {
          name: v.name.trim(),
          venue: v.venue.trim() || (venueList.length === 1 ? venueList[0].name : null),
          venues: venueList.length ? venueList : null,
          startDate: v.startDate,
          endDate: v.endDate || null,
          description: v.description.trim() || null,
        },
        config,
      );
      // Subir foto de portada si se seleccionó
      const cover = this.coverFile();
      if (cover) {
        try {
          await this.api.uploadCover(created.id, cover);
        } catch {
          this.toast.info('El torneo se creó, pero no se pudo subir la foto de portada. Puedes subirla después.');
        }
      }
      this.toast.success(`Torneo "${created.name}" creado en borrador. Ahora inscribe jugadores y genera el fixture.`);
      await this.router.navigate(['/super-admin/torneos', created.id]);
    } catch (err) {
      this.error.set(toFriendlyError(err));
    } finally {
      this.saving.set(false);
    }
  }
}
