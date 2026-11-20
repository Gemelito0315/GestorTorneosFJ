import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { FriendlyError, toFriendlyError } from '../../../core/api/api-error';
import type { AdminPlayer, PlayerCategory, PlayerWithPassword } from '../../../core/api/api.types';
import { Alert } from '../../../shared/alert/alert';
import { Icon } from '../../../shared/icon/icon';
import { ImageCropper } from '../../../shared/image-cropper/image-cropper';
import { Modal } from '../../../shared/modal/modal';
import { PlayerAvatar } from '../../../shared/player-avatar/player-avatar';
import { CATEGORY_LABELS, PLAYER_CATEGORIES } from '../../../shared/player-category/player-category';
import { ACCEPT_ATTRIBUTE, validateImageFile } from '../../../shared/utils/image-file';
import { similarCity } from '../../../shared/utils/text';
import { PlayersApi } from '../../players/players-api';

export type PlayerFormResult =
  | { mode: 'create'; result: PlayerWithPassword }
  | { mode: 'edit'; player: AdminPlayer };

/** Modal para registrar o editar un jugador (con foto opcional y recorte cuadrado). */
@Component({
  selector: 'app-player-form',
  imports: [ReactiveFormsModule, Modal, Alert, Icon, ImageCropper, PlayerAvatar],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './player-form.html',
  styleUrl: './player-form.scss',
})
export class PlayerForm {
  private readonly api = inject(PlayersApi);

  readonly open = input(false);
  /** null = crear; un jugador = editar. */
  readonly player = input<AdminPlayer | null>(null);
  readonly cities = input<string[]>([]);
  readonly closed = output<void>();
  readonly saved = output<PlayerFormResult>();

  protected readonly accept = ACCEPT_ATTRIBUTE;
  protected readonly form = inject(FormBuilder).nonNullable.group({
    name: ['', [Validators.required, Validators.minLength(2), Validators.maxLength(100)]],
    city: ['', [Validators.required, Validators.minLength(2), Validators.maxLength(80)]],
    email: ['', [Validators.email, Validators.maxLength(254)]],
    category: '' as PlayerCategory | '',
  });
  protected readonly categories = PLAYER_CATEGORIES;
  protected readonly categoryLabels = CATEGORY_LABELS;

  protected readonly isEdit = computed(() => this.player() !== null);
  protected readonly saving = signal(false);
  protected readonly error = signal<FriendlyError | null>(null);

  // Foto
  protected readonly file = signal<File | null>(null);
  protected readonly fileError = signal<string | null>(null);
  protected readonly cropEnabled = signal(true);
  protected readonly removePhoto = signal(false);
  protected readonly previewUrl = signal<string | null>(null);
  private readonly cropper = viewChild(ImageCropper);

  // Sugerencia de ciudad ("bogota" → "¿Quisiste decir Bogotá?")
  private readonly cityValue = toSignal(this.form.controls.city.valueChanges, { initialValue: '' });
  protected readonly citySuggestion = computed(() => similarCity(this.cityValue(), this.cities()));

  constructor() {
    // Cada vez que se abre, se carga el jugador (o se limpia para crear)
    effect(() => {
      if (!this.open()) return;
      const p = this.player();
      this.form.reset({ name: p?.name ?? '', city: p?.city ?? '', email: '', category: p?.category ?? '' });
      this.error.set(null);
      this.setFile(null);
      this.removePhoto.set(false);
      this.cropEnabled.set(true);
    });
    // Vista previa sin recorte: URL temporal que se libera al cambiar
    effect((onCleanup) => {
      const file = this.file();
      if (!file || this.cropEnabled()) {
        this.previewUrl.set(null);
        return;
      }
      const url = URL.createObjectURL(file);
      this.previewUrl.set(url);
      onCleanup(() => URL.revokeObjectURL(url));
    });
  }

  protected onFileChange(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0] ?? null;
    input.value = ''; // permite volver a elegir el mismo archivo
    if (!file) return;
    const problem = validateImageFile(file);
    this.fileError.set(problem);
    this.setFile(problem ? null : file);
    if (!problem) this.removePhoto.set(false);
  }

  protected clearPhoto() {
    this.setFile(null);
    this.fileError.set(null);
    if (this.player()?.photoUrl) this.removePhoto.set(true);
  }

  protected applySuggestion(city: string) {
    this.form.controls.city.setValue(city);
  }

  protected async submit() {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.saving.set(true);
    this.error.set(null);
    try {
      const file = this.file();
      const cropper = this.cropper();
      const photo = file ? (this.cropEnabled() && cropper ? await cropper.crop() : file) : null;
      const { name, city, email, category } = this.form.getRawValue();
      const value = { name, city, email, category: category || null, photo, removePhoto: this.removePhoto() };

      const current = this.player();
      if (current) {
        this.saved.emit({ mode: 'edit', player: await this.api.update(current.id, value) });
      } else {
        this.saved.emit({ mode: 'create', result: await this.api.create(value) });
      }
    } catch (err) {
      this.error.set(toFriendlyError(err));
    } finally {
      this.saving.set(false);
    }
  }

  protected invalid(control: 'name' | 'city' | 'email') {
    const c = this.form.controls[control];
    return c.invalid && c.touched;
  }

  private setFile(file: File | null) {
    this.file.set(file);
  }
}
