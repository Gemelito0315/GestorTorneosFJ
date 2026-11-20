import { httpResource } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { toFriendlyError } from '../../../core/api/api-error';
import type { City, Page, PublicPlayer } from '../../../core/api/api.types';
import { SeoService } from '../../../core/seo/seo.service';
import { Alert } from '../../../shared/alert/alert';
import { Icon } from '../../../shared/icon/icon';
import { Pagination } from '../../../shared/pagination/pagination';
import { PlayerAvatar } from '../../../shared/player-avatar/player-avatar';
import { CATEGORY_LABELS, CategoryBadge, PLAYER_CATEGORIES, isPlayerCategory } from '../../../shared/player-category/player-category';
import { PLAYERS_URL, filtersToParams } from '../../players/players-api';

const PAGE_SIZE = 12;

/**
 * Buscador público de jugadores (SSR).
 * La búsqueda vive en la URL: /jugadores?q=jose&ciudad=Bogotá&categoria=PRIMERA&pagina=2
 * → se puede compartir el enlace y funcionan atrás/adelante.
 * El formulario funciona incluso sin JavaScript (GET a /jugadores).
 */
@Component({
  selector: 'app-players-search',
  imports: [RouterLink, Alert, Icon, Pagination, PlayerAvatar, CategoryBadge],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './players-search.html',
  styleUrl: './players-search.scss',
})
export class PlayersSearch {
  private readonly router = inject(Router);
  private readonly seo = inject(SeoService);

  // Query params → inputs (withComponentInputBinding)
  readonly q = input<string>();
  readonly ciudad = input<string>();
  readonly categoria = input<string>();
  readonly pagina = input<string>();

  protected readonly categories = PLAYER_CATEGORIES;
  protected readonly categoryLabels = CATEGORY_LABELS;
  /** Categoría válida de la URL (lo demás se ignora). */
  protected readonly category = computed(() => {
    const value = this.categoria()?.toUpperCase();
    return isPlayerCategory(value) ? value : null;
  });

  protected readonly page = computed(() => Math.max(1, Number.parseInt(this.pagina() ?? '', 10) || 1));
  /** Texto del buscador: sigue a la URL, pero se puede escribir libremente. */
  protected readonly searchText = linkedSignal(() => this.q() ?? '');

  protected readonly results = httpResource<Page<PublicPlayer>>(() => ({
    url: PLAYERS_URL,
    params: filtersToParams({
      search: this.q(),
      city: this.ciudad(),
      category: this.category() ?? '',
      page: this.page(),
      limit: PAGE_SIZE,
    }),
  }));
  protected readonly lastResults = linkedSignal<Page<PublicPlayer> | undefined, Page<PublicPlayer> | undefined>({
    source: () => (this.results.hasValue() ? this.results.value() : undefined),
    computation: (value, previous) => value ?? previous?.value,
  });
  protected readonly error = computed(() => (this.results.error() ? toFriendlyError(this.results.error()) : null));

  private readonly citiesResource = httpResource<City[]>(() => `${PLAYERS_URL}/cities`);
  protected readonly cities = computed(() => (this.citiesResource.hasValue() ? this.citiesResource.value() : []));
  protected readonly hasFilters = computed(() => !!this.q() || !!this.ciudad() || !!this.category());

  private typingTimer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.typingTimer));

    effect(() => {
      const city = this.ciudad();
      const q = this.q();
      const category = this.category();
      const base = category ? `Jugadores de ${CATEGORY_LABELS[category]}` : 'Jugadores';
      const title = city ? `${base} · ${city}` : base;
      this.seo.set({
        title: q ? `“${q}” · ${title}` : title,
        description: city
          ? `Jugadores de billar a tres bandas de ${city}: perfiles, estadísticas e historial.`
          : 'Busca jugadores de billar a tres bandas por nombre, ciudad o categoría y consulta su perfil, estadísticas e historial.',
      });
    });
  }

  /** Mientras escribe: actualiza la URL tras una pausa (sin llenar el historial). */
  protected onType(event: Event) {
    const value = (event.target as HTMLInputElement).value;
    this.searchText.set(value);
    clearTimeout(this.typingTimer);
    this.typingTimer = setTimeout(() => this.navigate({ q: value.trim() || null, pagina: null }, true), 350);
  }

  protected onSubmit(event: Event) {
    event.preventDefault(); // con JavaScript navegamos sin recargar la página
    clearTimeout(this.typingTimer);
    this.navigate({ q: this.searchText().trim() || null, pagina: null });
  }

  protected onCity(event: Event) {
    const city = (event.target as HTMLSelectElement).value;
    this.navigate({ ciudad: city || null, pagina: null });
  }

  protected onCategory(event: Event) {
    const category = (event.target as HTMLSelectElement).value;
    this.navigate({ categoria: category || null, pagina: null });
  }

  protected clear() {
    clearTimeout(this.typingTimer);
    this.searchText.set('');
    this.navigate({ q: null, ciudad: null, categoria: null, pagina: null });
  }

  private navigate(params: Record<string, string | null>, replaceUrl = false) {
    void this.router.navigate(['/jugadores'], { queryParams: params, queryParamsHandling: 'merge', replaceUrl });
  }
}
