import { httpResource } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { FriendlyError, toFriendlyError } from '../../../core/api/api-error';
import type { CategoryDistances, ConfigValidation, TournamentConfig, TournamentTemplate, TournamentVenue } from '../../../core/api/api.types';
import { ToastService } from '../../../core/ui/toast.service';
import { Alert } from '../../../shared/alert/alert';
import { Icon } from '../../../shared/icon/icon';
import { CATEGORY_LABELS, DEFAULT_CATEGORY_DISTANCES, PLAYER_CATEGORIES } from '../../../shared/player-category/player-category';
import { formatDateRange } from '../../tournaments/tournament-labels';
import { TOURNAMENTS_URL, TournamentsApi } from '../../tournaments/tournaments-api';
import { CategoryDistancesEditor, validDistances } from '../../tournaments/ui/category-distances-editor';
import { CoverPicker } from '../../tournaments/ui/cover-picker';
import { VenuesEditor, namedVenues } from '../../tournaments/ui/venues-editor';
import { FormatEditor } from './format-editor/format-editor';

const STEPS = ['Datos generales', 'Plantilla', 'Fases', 'Resumen'] as const;

/** Asistente para crear un torneo: datos → plantilla → ajustar fases → resumen y validación. */
@Component({
  selector: 'app-tournament-wizard',
  imports: [ReactiveFormsModule, RouterLink, Alert, Icon, FormatEditor, CoverPicker, VenuesEditor, CategoryDistancesEditor],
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

  // ── Hándicap: distancia de cada categoría (solo si el formato usa hándicap) ──
  protected readonly distances = signal<CategoryDistances>({ ...DEFAULT_CATEGORY_DISTANCES });
  protected readonly handicap = computed(() => this.config()?.rules.handicap ?? false);
  protected readonly categories = PLAYER_CATEGORIES;
  protected readonly categoryLabels = CATEGORY_LABELS;

  protected readonly saving = signal(false);
  protected readonly error = signal<FriendlyError | null>(null);
  protected readonly dateRange = formatDateRange;

  /** Portada elegida: se sube después de crear el torneo. La vista previa es una URL local. */
  protected setCover(file: File | null) {
    const previous = this.coverPreview();
    if (previous) URL.revokeObjectURL(previous);
    this.coverFile.set(file);
    this.coverPreview.set(file ? URL.createObjectURL(file) : null);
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
        return !!this.validation()?.valid && (!this.handicap() || validDistances(this.distances()));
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

  protected async create() {
    const config = this.config();
    if (!config) return;
    this.saving.set(true);
    this.error.set(null);
    try {
      const v = this.info.getRawValue();
      const venueList = namedVenues(this.venues());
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
        this.handicap() ? this.distances() : null,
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
