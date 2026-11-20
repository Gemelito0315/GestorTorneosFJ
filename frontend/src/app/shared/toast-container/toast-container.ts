import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ToastService } from '../../core/ui/toast.service';
import { Icon } from '../icon/icon';

@Component({
  selector: 'app-toast-container',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="toasts" aria-live="polite" aria-atomic="false">
      @for (toast of toasts.toasts(); track toast.id) {
        <div class="toast glass--strong" [class]="'toast glass--strong toast--' + toast.kind" role="status">
          <app-icon [name]="toast.kind === 'success' ? 'check' : toast.kind === 'error' ? 'alert' : 'info'" />
          <span>{{ toast.message }}</span>
          @if (toast.action; as action) {
            <button type="button" class="btn btn--secondary btn--sm" (click)="action.run()">{{ action.label }}</button>
          }
          <button type="button" class="btn btn--ghost btn--sm" (click)="toasts.dismiss(toast.id)" aria-label="Cerrar aviso">
            <app-icon name="close" [size]="16" />
          </button>
        </div>
      }
    </div>
  `,
  styles: `
    .toasts {
      position: fixed;
      z-index: 1000;
      inset: auto var(--space-4) var(--space-4) var(--space-4);
      display: flex;
      flex-direction: column;
      gap: var(--space-2);
      pointer-events: none;
    }
    @media (min-width: 768px) {
      .toasts { left: auto; width: 380px; }
    }
    .toast {
      display: flex;
      align-items: center;
      gap: var(--space-3);
      padding: var(--space-2) var(--space-2) var(--space-2) var(--space-4);
      border-radius: var(--radius-md);
      font-size: var(--fs-sm);
      font-weight: var(--fw-medium);
      pointer-events: auto;
      animation: toast-in 200ms ease-out;
      span { flex: 1; }
    }
    .toast--success { color: var(--color-success); }
    .toast--error { color: var(--color-danger); }
    .toast--info { color: var(--color-info); }
    @keyframes toast-in {
      from { opacity: 0; transform: translateY(10px); }
    }
  `,
})
export class ToastContainer {
  protected readonly toasts = inject(ToastService);
}
