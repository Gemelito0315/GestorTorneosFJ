import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { Icon, IconName } from '../../shared/icon/icon';

/** Resumen del SUPER_ADMIN: accesos rápidos a sus secciones. */
@Component({
  selector: 'app-super-admin-home',
  imports: [RouterLink, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h1 class="page-title">Hola 👋</h1>
    <p class="page-subtitle">{{ auth.user()?.email }} · Panel de super administrador</p>

    <div class="grid shortcuts">
      @for (s of shortcuts; track s.path) {
        <a class="card shortcut" [routerLink]="s.path">
          <span class="shortcut__icon"><app-icon [name]="s.icon" /></span>
          <strong>{{ s.title }}</strong>
          <span class="text-muted">{{ s.text }}</span>
          @if (s.soon) {
            <span class="badge badge--warning">En construcción</span>
          }
        </a>
      }
    </div>
  `,
  styles: `
    .shortcut {
      display: flex;
      flex-direction: column;
      gap: var(--space-2);
      color: var(--color-ink);
      text-decoration: none;
      transition: transform var(--transition-fast), box-shadow var(--transition-fast);
      &:hover {
        transform: translateY(-2px);
        box-shadow: var(--shadow-lg);
      }
      .badge { align-self: flex-start; }
    }
    .shortcut__icon {
      display: inline-grid;
      place-items: center;
      width: 44px;
      height: 44px;
      border-radius: var(--radius-md);
      background: var(--color-ink);
      color: #fff;
    }
  `,
})
export class SuperAdminHome {
  protected readonly auth = inject(AuthService);
  protected readonly shortcuts: {
    path: string;
    icon: IconName;
    title: string;
    text: string;
    soon?: boolean;
  }[] = [
    { path: '/super-admin/admins', icon: 'shield', title: 'Administradores', text: 'Crea admins, actívalos o desactívalos y resetea contraseñas.' },
    { path: '/super-admin/torneos', icon: 'trophy', title: 'Torneos', text: 'Crea torneos y define su formato.', soon: true },
    { path: '/admin/jugadores', icon: 'users', title: 'Jugadores', text: 'Registra jugadores y sus cuentas.', soon: true },
    { path: '/admin/partidas', icon: 'list', title: 'Partidas y resultados', text: 'Carga resultados de las partidas.', soon: true },
  ];
}
