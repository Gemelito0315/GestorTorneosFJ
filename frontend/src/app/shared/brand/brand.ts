import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';

/** Logo + nombre de la app. Cambia aquí el nombre del producto. */
@Component({
  selector: 'app-brand',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <a routerLink="/" class="brand" aria-label="Tres Bandas – inicio">
      <span class="brand__logo" aria-hidden="true"><i></i><i></i><i></i></span>
      <span class="brand__name">Tres Bandas</span>
    </a>
  `,
  styles: `
    .brand {
      display: inline-flex;
      align-items: center;
      gap: var(--space-2);
      color: var(--color-ink);
      text-decoration: none;
      font: var(--fw-bold) var(--fs-lg) / 1 var(--font-heading);
      letter-spacing: -0.02em;
    }
    .brand__logo {
      position: relative;
      width: 30px;
      height: 26px;

      i {
        position: absolute;
        width: 14px;
        height: 14px;
        border-radius: 50%;
        box-shadow: inset -2px -3px 3px rgb(0 0 0 / 0.18);
      }
      i:nth-child(1) { left: 0; bottom: 0; background: #fbfbf8; border: 1px solid var(--color-border-strong); }
      i:nth-child(2) { left: 8px; top: 0; background: var(--color-yellow); }
      i:nth-child(3) { right: 0; bottom: 0; background: var(--color-red); }
    }
  `,
})
export class Brand {}
