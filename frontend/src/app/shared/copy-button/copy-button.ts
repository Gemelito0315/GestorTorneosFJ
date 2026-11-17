import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { Icon } from '../icon/icon';

/** Botón que copia un texto al portapapeles y confirma con "¡Copiado!". */
@Component({
  selector: 'app-copy-button',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button
      type="button"
      class="btn btn--sm"
      [class.btn--success]="copied()"
      [class.btn--secondary]="!copied()"
      (click)="copy()"
    >
      <app-icon [name]="copied() ? 'check' : 'copy'" [size]="16" />
      {{ copied() ? '¡Copiado!' : label() }}
    </button>
    <span class="visually-hidden" aria-live="polite">{{ copied() ? 'Copiado al portapapeles' : '' }}</span>
  `,
})
export class CopyButton {
  private readonly document = inject(DOCUMENT);

  readonly text = input.required<string>();
  readonly label = input('Copiar');
  protected readonly copied = signal(false);

  protected async copy() {
    try {
      await navigator.clipboard.writeText(this.text());
    } catch {
      this.legacyCopy(this.text()); // http sin HTTPS o permisos denegados
    }
    this.copied.set(true);
    setTimeout(() => this.copied.set(false), 2000);
  }

  private legacyCopy(text: string) {
    const area = this.document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    this.document.body.appendChild(area);
    area.select();
    this.document.execCommand('copy');
    area.remove();
  }
}
