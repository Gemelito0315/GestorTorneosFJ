import { HttpErrorResponse, httpResource } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  RESPONSE_INIT,
  computed,
  effect,
  inject,
  input,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { toFriendlyError } from '../../../core/api/api-error';
import type { PublicPlayer } from '../../../core/api/api.types';
import { SeoService } from '../../../core/seo/seo.service';
import { Alert } from '../../../shared/alert/alert';
import { Icon, IconName } from '../../../shared/icon/icon';
import { PlayerAvatar } from '../../../shared/player-avatar/player-avatar';
import { PLAYERS_URL } from '../../players/players-api';

/** Perfil público de un jugador (SSR). Nunca muestra email ni datos de cuenta. */
@Component({
  selector: 'app-player-profile',
  imports: [RouterLink, Alert, Icon, PlayerAvatar],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './player-profile.html',
  styleUrl: './player-profile.scss',
})
export class PlayerProfile {
  private readonly seo = inject(SeoService);
  /** Solo existe en el servidor: permite responder con el código HTTP correcto. */
  private readonly responseInit = inject(RESPONSE_INIT, { optional: true });

  /** Parámetro :id de la ruta (withComponentInputBinding) */
  readonly id = input.required<string>();

  private readonly playerId = computed(() => {
    const n = Number(this.id());
    return Number.isInteger(n) && n > 0 ? n : null;
  });

  protected readonly player = httpResource<PublicPlayer>(() => {
    const id = this.playerId();
    return id ? `${PLAYERS_URL}/${id}` : undefined; // id inválido → no se pide nada
  });

  protected readonly value = computed(() => (this.player.hasValue() ? this.player.value() : undefined));
  protected readonly notFound = computed(() => {
    const error = this.player.error();
    return this.playerId() === null || (error instanceof HttpErrorResponse && error.status === 404);
  });
  protected readonly otherError = computed(() => {
    const error = this.player.error();
    return error && !this.notFound() ? toFriendlyError(error) : null;
  });

  protected readonly upcoming: { icon: IconName; title: string; text: string }[] = [
    { icon: 'bar-chart', title: 'Estadísticas', text: 'Promedio general, mayor serie, partidas ganadas y perdidas.' },
    { icon: 'trophy', title: 'Torneos', text: 'Torneos en los que ha participado y su posición final.' },
    { icon: 'list', title: 'Historial de partidas', text: 'Cada partida con rival, carambolas, entradas y promedio.' },
  ];

  constructor() {
    effect(() => {
      const player = this.value();
      if (player) {
        this.seo.set({
          title: `${player.name} — ${player.city}`,
          description: `Perfil de ${player.name}, jugador de billar a tres bandas de ${player.city}: estadísticas, torneos e historial de partidas.`,
          image: player.photoUrl,
          type: 'profile',
        });
      } else if (this.notFound()) {
        // En SSR: 404 real para buscadores y enlaces rotos
        if (this.responseInit) this.responseInit.status = 404;
        this.seo.set({ title: 'Jugador no encontrado', noIndex: true });
      }
    });
  }
}
