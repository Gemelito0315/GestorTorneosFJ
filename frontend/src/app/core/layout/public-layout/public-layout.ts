import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { Brand } from '../../../shared/brand/brand';
import { Icon } from '../../../shared/icon/icon';
import { AuthMenu } from '../auth-menu/auth-menu';

/** Layout público: navbar de vidrio + contenido + footer. */
@Component({
  selector: 'app-public-layout',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, Brand, Icon, AuthMenu],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './public-layout.html',
  styleUrl: './public-layout.scss',
})
export class PublicLayout {
  protected readonly menuOpen = signal(false);
  protected readonly year = new Date().getFullYear();

  protected readonly links = [
    { path: '/', label: 'Inicio', exact: true },
    { path: '/torneos', label: 'Torneos', exact: false },
    { path: '/jugadores', label: 'Jugadores', exact: false },
    { path: '/ranking', label: 'Ranking', exact: false },
  ];

  protected toggleMenu() {
    this.menuOpen.update((open) => !open);
  }
  protected closeMenu() {
    this.menuOpen.set(false);
  }
}
