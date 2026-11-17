import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { Icon, IconName } from '../icon/icon';

export type AlertKind = 'error' | 'success' | 'warning' | 'info';

const ICON_BY_KIND: Record<AlertKind, IconName> = {
  error: 'alert',
  success: 'check',
  warning: 'alert',
  info: 'info',
};

/** Mensaje en línea (errores de formulario, avisos). Con `details`, muestra una lista. */
@Component({
  selector: 'app-alert',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="alert"
      [class]="'alert alert--' + kind()"
      [attr.role]="kind() === 'error' ? 'alert' : 'status'"
    >
      <app-icon [name]="icon()" />
      <div>
        <p class="alert__message"><ng-content /></p>
        @if (details().length) {
          <ul class="alert__details">
            @for (detail of details(); track $index) {
              <li>{{ detail }}</li>
            }
          </ul>
        }
      </div>
    </div>
  `,
  styles: `
    .alert {
      display: flex;
      gap: var(--space-3);
      align-items: flex-start;
      padding: var(--space-3) var(--space-4);
      border-radius: var(--radius-md);
      font-size: var(--fs-sm);
      border: 1px solid transparent;
    }
    .alert__message {
      margin: 0;
      font-weight: var(--fw-medium);
    }
    .alert__details {
      margin: var(--space-1) 0 0;
      padding-left: var(--space-4);
    }
    .alert--error { background: var(--color-danger-bg); color: var(--color-danger); border-color: #f5c2c2; }
    .alert--success { background: var(--color-success-bg); color: var(--color-success); border-color: #b5e2da; }
    .alert--warning { background: var(--color-warning-bg); color: var(--color-warning); border-color: #f8dc8b; }
    .alert--info { background: var(--color-info-bg); color: var(--color-info); border-color: #c3d5f4; }
  `,
})
export class Alert {
  readonly kind = input<AlertKind>('error');
  readonly details = input<string[]>([]);
  protected readonly icon = computed(() => ICON_BY_KIND[this.kind()]);
}
