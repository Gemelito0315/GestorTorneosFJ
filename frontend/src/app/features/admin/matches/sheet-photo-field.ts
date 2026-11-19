import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, model, signal } from '@angular/core';
import { ToastService } from '../../../core/ui/toast.service';
import { Icon } from '../../../shared/icon/icon';
import { Modal } from '../../../shared/modal/modal';
import { ACCEPT_ATTRIBUTE, validateImageFile } from '../../../shared/utils/image-file';

/**
 * Foto de la planilla / marcador de una partida (privada: solo se ve en el panel).
 * No sube nada: deja en `file` la foto elegida y en `removed` si se quitó la actual; la página la
 * envía al guardar el resultado. La validación del cliente (tipo y 5 MB) es la misma que la de las
 * fotos de jugadores; el backend vuelve a validar el contenido real.
 */
@Component({
  selector: 'app-sheet-photo-field',
  imports: [Icon, Modal],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="sheet card">
      <h2 class="sheet__title"><app-icon name="camera" [size]="20" /> Planilla o foto del marcador</h2>
      <p class="sheet__hint text-muted">Opcional. Respaldo de la planilla firmada o de la pantalla del marcador. Solo la ven los administradores.</p>

      @if (shownUrl(); as url) {
        <div class="sheet__viewer">
          <button type="button" class="sheet__thumb" (click)="zoom.set(true)" aria-label="Ver la planilla ampliada">
            <img [src]="url" alt="" />
          </button>
          <div class="sheet__meta">
            <span class="badge" [class.badge--warning]="file()" [class.badge--success]="!file()">
              {{ file() ? 'Nueva foto: se sube al guardar' : 'Foto de la planilla adjunta' }}
            </span>
            @if (canEdit()) {
              <div class="row">
                <label class="btn btn--secondary btn--sm">
                  <app-icon name="refresh" [size]="14" /> Cambiar foto
                  <input type="file" [accept]="accept" capture="environment" class="visually-hidden" (change)="pick($event)" />
                </label>
                <button type="button" class="btn btn--ghost btn--sm sheet__remove" (click)="remove()">
                  <app-icon name="trash" [size]="14" /> Quitar foto
                </button>
              </div>
            }
          </div>
        </div>
      } @else {
        <label class="sheet__drop" [class.is-disabled]="!canEdit()">
          <input type="file" [accept]="accept" capture="environment" class="visually-hidden" [disabled]="!canEdit()" (change)="pick($event)" />
          <app-icon name="upload" [size]="24" />
          <strong>Tomar foto o elegir archivo</strong>
          <span class="text-muted">JPG, PNG o WEBP (máx. 5 MB)</span>
        </label>
      }
    </section>

    <app-modal [open]="zoom()" (closed)="zoom.set(false)" title="Planilla de la partida">
      @if (shownUrl(); as url) {
        <img class="sheet__full" [src]="url" alt="Planilla de la partida ampliada" />
      }
      <div modal-actions>
        @if (savedUrl() && !file()) {
          <a class="btn btn--secondary" [href]="savedUrl()" target="_blank" rel="noopener">
            <app-icon name="external-link" [size]="16" /> Tamaño original
          </a>
        }
        <button type="button" class="btn btn--primary" (click)="zoom.set(false)">Cerrar</button>
      </div>
    </app-modal>
  `,
  styles: `
    .sheet { margin-bottom: var(--space-4); }
    .sheet__title { display: flex; align-items: center; gap: var(--space-2); margin: 0; font-size: var(--fs-base); }
    .sheet__hint { margin: var(--space-1) 0 var(--space-3); font-size: var(--fs-xs); }
    .sheet__viewer { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-3); }
    .sheet__thumb {
      width: 140px;
      height: 100px;
      padding: 0;
      border: 1px solid var(--color-border);
      border-radius: var(--radius-md);
      overflow: hidden;
      background: var(--color-surface-alt);
      cursor: zoom-in;
      img { width: 100%; height: 100%; object-fit: cover; display: block; }
    }
    .sheet__meta { display: flex; flex-direction: column; align-items: flex-start; gap: var(--space-2); }
    .sheet__remove { color: var(--color-danger); }
    .sheet__drop {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: var(--space-1);
      padding: var(--space-4) var(--space-3);
      border: 2px dashed var(--color-border-strong);
      border-radius: var(--radius-lg);
      color: var(--color-teal-strong);
      text-align: center;
      cursor: pointer;
      strong { color: var(--color-ink); font-size: var(--fs-sm); }
      span { font-size: var(--fs-xs); }
      &:hover:not(.is-disabled) { border-color: var(--color-teal-strong); background: var(--color-teal-soft); }
      &.is-disabled { opacity: 0.6; cursor: not-allowed; }
    }
    .sheet__full { display: block; max-width: 100%; max-height: 65vh; margin: 0 auto; object-fit: contain; }
  `,
})
export class SheetPhotoField {
  private readonly toast = inject(ToastService);

  /** URL de la foto ya guardada (null = no hay). */
  readonly savedUrl = input<string | null>(null);
  readonly canEdit = input(false);
  /** Foto nueva elegida (se sube al guardar). */
  readonly file = model<File | null>(null);
  /** true = quitar la foto guardada al guardar. */
  readonly removed = model(false);

  protected readonly accept = ACCEPT_ATTRIBUTE;
  protected readonly zoom = signal(false);
  private readonly previewUrl = signal<string | null>(null);
  protected readonly shownUrl = computed(() => this.previewUrl() ?? (this.removed() ? null : this.savedUrl()));

  constructor() {
    // Vista previa local de la foto elegida (se libera al cambiarla o al salir)
    effect((onCleanup) => {
      const file = this.file();
      if (!file) {
        this.previewUrl.set(null);
        return;
      }
      const url = URL.createObjectURL(file);
      this.previewUrl.set(url);
      onCleanup(() => URL.revokeObjectURL(url));
    });
    inject(DestroyRef).onDestroy(() => this.file.set(null));
  }

  protected pick(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    const error = validateImageFile(file);
    if (error) {
      this.toast.error(error);
      return;
    }
    this.file.set(file);
    this.removed.set(false);
  }

  protected remove() {
    this.file.set(null);
    this.removed.set(!!this.savedUrl());
  }
}
