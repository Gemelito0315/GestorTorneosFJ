import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Icon } from '../../../shared/icon/icon';
import { AuthService } from '../../auth/auth.service';

/**
 * Botones de sesión del navbar público.
 * ngSkipHydration: en el servidor nunca hay sesión (el token vive en el navegador),
 * así que este bloque se pinta de nuevo en el navegador en vez de hidratarse,
 * evitando diferencias entre el HTML del servidor y el del navegador.
 */
@Component({
  selector: 'app-auth-menu',
  imports: [RouterLink, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { ngSkipHydration: 'true', class: 'auth-menu' },
  template: `
    @if (auth.isLoggedIn()) {
      <a class="btn btn--primary btn--sm" [routerLink]="auth.homeUrl()">
        <app-icon name="user" [size]="16" /> Mi panel
      </a>
      <button type="button" class="btn btn--ghost btn--sm" (click)="auth.logout()">
        <app-icon name="logout" [size]="16" /> Salir
      </button>
    } @else {
      <a class="btn btn--primary btn--sm" routerLink="/login">
        <app-icon name="login" [size]="16" /> Ingresar
      </a>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2);
    }
  `,
})
export class AuthMenu {
  protected readonly auth = inject(AuthService);
}
