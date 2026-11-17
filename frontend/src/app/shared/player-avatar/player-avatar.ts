import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { initials } from '../utils/text';

/** Colores de fondo para las iniciales (todos con texto blanco ≥ 4.5:1). */
const AVATAR_COLORS = ['#1d2433', '#b91c1c', '#1f7a70', '#78350f', '#1e4fa3', '#6b21a8'];

/** Mismo nombre → mismo color, siempre (también en el servidor, para el SSR). */
export function avatarColor(name: string): string {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.codePointAt(0)!) >>> 0;
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}

/** Foto del jugador o, si no tiene (o falla al cargar), sus iniciales. */
@Component({
  selector: 'app-player-avatar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'avatar',
    '[style.--avatar-size.px]': 'size()',
  },
  template: `
    @if (photoUrl() && !failed()) {
      <img
        [src]="photoUrl()"
        [alt]="decorative() ? '' : 'Foto de ' + name()"
        [width]="size()"
        [height]="size()"
        loading="lazy"
        decoding="async"
        (error)="failed.set(true)"
      />
    } @else {
      <span
        class="avatar__initials"
        [style.background]="color()"
        [attr.role]="decorative() ? null : 'img'"
        [attr.aria-label]="decorative() ? null : name()"
        [attr.aria-hidden]="decorative() ? 'true' : null"
      >{{ text() }}</span>
    }
  `,
  styles: `
    :host {
      display: inline-flex;
      flex-shrink: 0;
      width: var(--avatar-size);
      height: var(--avatar-size);
      border-radius: 50%;
      overflow: hidden;
      box-shadow: 0 0 0 2px rgb(255 255 255 / 0.9), var(--shadow-sm);
    }
    img {
      width: 100%;
      height: 100%;
      object-fit: cover;
    }
    .avatar__initials {
      display: grid;
      place-items: center;
      width: 100%;
      height: 100%;
      color: #fff;
      font: var(--fw-bold) calc(var(--avatar-size) * 0.38) / 1 var(--font-heading);
      letter-spacing: 0.02em;
      user-select: none;
    }
  `,
})
export class PlayerAvatar {
  readonly name = input.required<string>();
  readonly photoUrl = input<string | null>(null);
  readonly size = input(48);
  /** true cuando el nombre ya aparece al lado (evita que el lector de pantalla lo lea dos veces). */
  readonly decorative = input(false);

  protected readonly failed = signal(false);
  protected readonly text = computed(() => initials(this.name()));
  protected readonly color = computed(() => avatarColor(this.name()));
}
