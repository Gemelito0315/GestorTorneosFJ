import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { filter } from 'rxjs';
import { Brand } from '../../../shared/brand/brand';
import { Icon } from '../../../shared/icon/icon';
import { AuthService } from '../../auth/auth.service';
import { ROLE_LABELS } from '../../auth/roles';
import { menuForRole } from './panel-menu';

/** Layout del panel: menú lateral de vidrio (cajón en celular) según el rol. */
@Component({
  selector: 'app-panel-layout',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, Brand, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './panel-layout.html',
  styleUrl: './panel-layout.scss',
})
export class PanelLayout {
  protected readonly auth = inject(AuthService);
  protected readonly sidebarOpen = signal(false);

  protected readonly menu = computed(() => {
    const role = this.auth.role();
    return role ? menuForRole(role) : [];
  });
  protected readonly roleLabel = computed(() => {
    const role = this.auth.role();
    return role ? ROLE_LABELS[role] : '';
  });

  constructor() {
    // Cierra el cajón al navegar (celular)
    inject(Router)
      .events.pipe(
        filter((e) => e instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.sidebarOpen.set(false));
  }

  protected toggleSidebar() {
    this.sidebarOpen.update((open) => !open);
  }
}
