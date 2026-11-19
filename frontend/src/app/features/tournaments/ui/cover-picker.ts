import { ChangeDetectionStrategy, Component, inject, input, output } from '@angular/core';
import { ToastService } from '../../../core/ui/toast.service';
import { Icon } from '../../../shared/icon/icon';
import { ACCEPT_ATTRIBUTE, validateImageFile } from '../../../shared/utils/image-file';

/**
 * Portada / afiche del torneo (pública). Lo usan el asistente (la sube al crear) y la gestión
 * (la sube al momento). Valida tipo y tamaño en el cliente con validateImageFile(); el backend
 * vuelve a validar el contenido real y la convierte a WEBP de hasta 1400×800.
 */
@Component({
  selector: 'app-cover-picker',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="cover">
      <h3>Portada <span class="text-muted">(opcional)</span></h3>
      <p class="form-hint text-muted">Se muestra como banner del torneo. Ideal: horizontal, 1400×800 px.</p>
      @if (url(); as src) {
        <img class="cover__img" [src]="src" alt="Portada del torneo" />
        @if (!disabled()) {
          <div class="row">
            <label class="btn btn--secondary btn--sm" [class.is-disabled]="busy()">
              <app-icon name="image" [size]="16" /> Cambiar
              <input type="file" class="visually-hidden" [accept]="accept" [disabled]="busy()" (change)="pick($event)" />
            </label>
            <button type="button" class="btn btn--ghost btn--sm text-danger" [disabled]="busy()" (click)="removed.emit()">
              <app-icon name="trash" [size]="16" /> Quitar
            </button>
          </div>
        }
      } @else if (!disabled()) {
        <label class="cover__drop" [class.is-disabled]="busy()">
          <input type="file" class="visually-hidden" [accept]="accept" [disabled]="busy()" (change)="pick($event)" />
          <app-icon name="image" [size]="22" /> Elegir imagen
        </label>
      } @else {
        <p class="text-muted">Sin portada.</p>
      }
    </section>
  `,
  styles: `
    .cover { margin-top: var(--space-4); padding-top: var(--space-3); border-top: 1px solid var(--color-border); }
    .cover h3 { margin: 0; font-size: var(--fs-lg); }
    .cover__img {
      display: block;
      width: 100%;
      max-width: 480px;
      aspect-ratio: 7 / 4;
      margin-bottom: var(--space-2);
      border-radius: var(--radius-lg);
      object-fit: cover;
      background: var(--color-surface-alt);
    }
    .cover__drop {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      padding: var(--space-3) var(--space-4);
      border: 2px dashed var(--color-border-strong);
      border-radius: var(--radius-lg);
      color: var(--color-ink-soft);
      cursor: pointer;
      &:hover { border-color: var(--color-teal-strong); color: var(--color-teal-strong); }
    }
    .is-disabled { opacity: 0.6; pointer-events: none; }
  `,
})
export class CoverPicker {
  private readonly toast = inject(ToastService);

  /** Imagen actual (URL guardada o vista previa local). */
  readonly url = input<string | null>(null);
  readonly busy = input(false);
  readonly disabled = input(false);
  /** Imagen elegida y ya validada. */
  readonly picked = output<File>();
  readonly removed = output<void>();

  protected readonly accept = ACCEPT_ATTRIBUTE;

  protected pick(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    const error = validateImageFile(file);
    if (error) this.toast.error(error);
    else this.picked.emit(file);
  }
}
