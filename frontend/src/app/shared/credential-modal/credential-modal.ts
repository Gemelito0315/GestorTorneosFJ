import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { Alert } from '../alert/alert';
import { CopyButton } from '../copy-button/copy-button';
import { Modal } from '../modal/modal';

/** Datos de una contraseña temporal que se muestra UNA sola vez. */
export interface TemporaryCredential {
  title: string;
  /** A quién se le entrega (email o nombre). */
  recipient: string;
  password: string;
}

/**
 * Modal con la contraseña temporal + botón copiar. No se cierra con Esc ni clic fuera:
 * solo con "Ya la copié". Al cerrarse, quien lo usa debe descartar la contraseña.
 */
@Component({
  selector: 'app-credential-modal',
  imports: [Modal, Alert, CopyButton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-modal [open]="!!credential()" [dismissible]="false" (closed)="closed.emit()" [title]="credential()?.title ?? ''">
      @if (credential(); as cred) {
        <app-alert kind="warning">
          Copia esta contraseña ahora y entrégasela a <strong>{{ cred.recipient }}</strong> por un canal
          seguro. <strong>No se volverá a mostrar.</strong>
        </app-alert>
        <div class="credential">
          <span class="credential__label">Contraseña temporal</span>
          <code class="credential__value">{{ cred.password }}</code>
          <app-copy-button [text]="cred.password" />
        </div>
        <p class="text-muted credential__hint">
          Al ingresar por primera vez, el sistema le pedirá crear una contraseña personal.
        </p>
      }
      <div modal-actions>
        <button type="button" class="btn btn--primary" (click)="closed.emit()">Ya la copié</button>
      </div>
    </app-modal>
  `,
  styles: `
    .credential {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-2) var(--space-3);
      margin-top: var(--space-4);
      padding: var(--space-3) var(--space-4);
      border-radius: var(--radius-md);
      background: var(--color-surface);
      border: 1px dashed var(--color-border-strong);
    }
    .credential__label {
      flex-basis: 100%;
      font-size: var(--fs-xs);
      font-weight: var(--fw-semibold);
      color: var(--color-muted);
    }
    .credential__value {
      flex: 1;
      font: var(--fw-semibold) var(--fs-lg) / 1.3 ui-monospace, 'Cascadia Mono', Consolas, monospace;
      letter-spacing: 0.04em;
      word-break: break-all;
    }
    .credential__hint {
      margin: var(--space-3) 0 0;
      font-size: var(--fs-sm);
    }
  `,
})
export class CredentialModal {
  readonly credential = input<TemporaryCredential | null>(null);
  readonly closed = output<void>();
}
