import { httpResource } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { environment } from '../../../environments/environment';
import { toFriendlyError } from '../../core/api/api-error';
import type { PublicPlayer } from '../../core/api/api.types';
import { AuthService } from '../../core/auth/auth.service';
import { Alert } from '../../shared/alert/alert';
import { Icon } from '../../shared/icon/icon';
import { PlayerAvatar } from '../../shared/player-avatar/player-avatar';
import { PlayerStatsPanel } from '../stats/player-stats-panel';

/** Panel del jugador: su ficha, sus estadísticas completas y enlace a su perfil público. */
@Component({
  selector: 'app-my-profile',
  imports: [RouterLink, Alert, Icon, PlayerAvatar, PlayerStatsPanel],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h1 class="page-title">Mi perfil</h1>
    <p class="page-subtitle">{{ auth.user()?.email }}</p>

    @if (player(); as p) {
      <section class="mine card">
        <app-player-avatar [name]="p.name" [photoUrl]="p.photoUrl" [size]="112" />
        <div class="mine__info">
          <h2>{{ p.name }}</h2>
          <p class="mine__city"><app-icon name="map-pin" [size]="16" /> {{ p.city }}</p>
          <a class="btn btn--primary btn--sm" [routerLink]="['/jugadores', p.id]">
            <app-icon name="external-link" [size]="16" /> Ver mi perfil público
          </a>
        </div>
      </section>
      <p class="text-muted hint">
        ¿Tu nombre, ciudad o foto no son correctos? Pídele a un administrador que los actualice.
      </p>
      <app-player-stats-panel class="stats" [playerId]="p.id" mode="local" />
    } @else if (error(); as err) {
      <app-alert kind="error">{{ err.message }}</app-alert>
    } @else {
      <p class="text-muted" role="status">Cargando tu ficha…</p>
    }
  `,
  styles: `
    .mine {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: var(--space-4);
      text-align: center;
      max-width: 640px;
    }
    @media (min-width: 768px) {
      .mine { flex-direction: row; text-align: left; }
    }
    .mine__info {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: var(--space-2);
    }
    @media (min-width: 768px) {
      .mine__info { align-items: flex-start; }
    }
    .mine__info h2 { margin: 0; }
    .mine__city {
      margin: 0;
      display: inline-flex;
      align-items: center;
      gap: var(--space-1);
      color: var(--color-muted);
    }
    .hint { max-width: 640px; margin-top: var(--space-4); font-size: var(--fs-sm); }
    .stats { margin-top: var(--space-6); }
  `,
})
export class MyProfile {
  protected readonly auth = inject(AuthService);
  private readonly resource = httpResource<PublicPlayer>(() => `${environment.apiUrl}/me/player`);
  protected readonly player = computed(() => (this.resource.hasValue() ? this.resource.value() : undefined));
  protected readonly error = computed(() => (this.resource.error() ? toFriendlyError(this.resource.error()) : null));
}
