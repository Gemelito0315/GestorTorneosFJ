import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  effect,
  input,
  output,
  viewChild,
} from '@angular/core';
import { Icon } from '../icon/icon';

/**
 * Modal accesible basado en <dialog> nativo (atrapa el foco y cierra con Esc).
 * Uso: <app-modal [open]="abierto()" (closed)="abierto.set(false)" title="…">…</app-modal>
 */
@Component({
  selector: 'app-modal',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog
      #dialog
      class="modal glass--strong"
      [attr.aria-labelledby]="titleId"
      (close)="closed.emit()"
      (click)="onBackdropClick($event)"
    >
      <header class="modal__header">
        <h2 class="modal__title" [id]="titleId">{{ title() }}</h2>
        @if (dismissible()) {
          <button type="button" class="btn btn--ghost btn--icon" (click)="close()" aria-label="Cerrar">
            <app-icon name="close" />
          </button>
        }
      </header>
      <div class="modal__body"><ng-content /></div>
      <footer class="modal__footer"><ng-content select="[modal-actions]" /></footer>
    </dialog>
  `,
  styles: `
    .modal {
      width: min(100% - 2rem, 480px);
      max-height: calc(100dvh - 2rem);
      padding: var(--space-5);
      border-radius: var(--radius-xl);
      color: var(--color-ink);
      overflow: auto;
    }
    .modal::backdrop {
      background: rgb(29 36 51 / 0.45);
    }
    @media (prefers-reduced-transparency: no-preference) {
      .modal::backdrop {
        -webkit-backdrop-filter: blur(3px);
        backdrop-filter: blur(3px);
      }
    }
    .modal[open] {
      animation: modal-in 180ms ease-out;
    }
    @keyframes modal-in {
      from { opacity: 0; transform: translateY(8px) scale(0.98); }
    }
    .modal__header {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: var(--space-3);
      margin-bottom: var(--space-3);
    }
    .modal__title {
      font-size: var(--fs-xl);
      margin: 0;
      padding-top: var(--space-2);
    }
    .modal__footer {
      margin-top: var(--space-5);
    }
    .modal__footer:empty {
      display: none;
    }
  `,
})
export class Modal {
  private static nextId = 0;

  readonly open = input(false);
  readonly title = input.required<string>();
  /** Si es false, no se puede cerrar con Esc, clic fuera ni la X (p. ej. contraseña temporal). */
  readonly dismissible = input(true);
  readonly closed = output<void>();

  protected readonly titleId = `modal-title-${Modal.nextId++}`;
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  constructor() {
    effect(() => {
      const el = this.dialog().nativeElement;
      if (this.open() && !el.open) el.showModal();
      else if (!this.open() && el.open) el.close();
    });
    // Bloquea Esc cuando no es descartable
    effect((onCleanup) => {
      const el = this.dialog().nativeElement;
      const onCancel = (event: Event) => {
        if (!this.dismissible()) event.preventDefault();
      };
      el.addEventListener('cancel', onCancel);
      onCleanup(() => el.removeEventListener('cancel', onCancel));
    });
  }

  close() {
    this.dialog().nativeElement.close();
  }

  protected onBackdropClick(event: MouseEvent) {
    // Un clic directamente sobre <dialog> (no sobre su contenido) es un clic en el fondo
    if (this.dismissible() && event.target === this.dialog().nativeElement) this.close();
  }
}
