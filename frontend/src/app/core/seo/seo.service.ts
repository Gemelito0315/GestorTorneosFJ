import { DOCUMENT } from '@angular/common';
import { Injectable, inject } from '@angular/core';
import { Meta, Title } from '@angular/platform-browser';

export const APP_NAME = 'Tres Bandas';
const DEFAULT_DESCRIPTION =
  'Torneos de billar a tres bandas: resultados, cuadros, estadísticas e historial de jugadores.';

export interface SeoData {
  /** Título de la pestaña y al compartir (sin el nombre de la app; se agrega solo). */
  title: string;
  description?: string;
  /** URL absoluta de una imagen para redes sociales (Open Graph). */
  image?: string | null;
  type?: 'website' | 'profile';
  /** true para pedir a los buscadores que no indexen la página (p. ej. 404). */
  noIndex?: boolean;
}

/**
 * Título y meta tags por página. Funciona también en el servidor (SSR),
 * así Google y las vistas previas de WhatsApp/redes ven los datos correctos.
 */
@Injectable({ providedIn: 'root' })
export class SeoService {
  private readonly title = inject(Title);
  private readonly meta = inject(Meta);
  private readonly document = inject(DOCUMENT);

  set(data: SeoData): void {
    const fullTitle = `${data.title} | ${APP_NAME}`;
    const description = data.description ?? DEFAULT_DESCRIPTION;

    this.title.setTitle(fullTitle);
    this.meta.updateTag({ name: 'description', content: description });
    this.meta.updateTag({ property: 'og:title', content: fullTitle });
    this.meta.updateTag({ property: 'og:description', content: description });
    this.meta.updateTag({ property: 'og:type', content: data.type ?? 'website' });
    this.meta.updateTag({ property: 'og:site_name', content: APP_NAME });
    this.meta.updateTag({ name: 'twitter:card', content: data.image ? 'summary_large_image' : 'summary' });

    if (data.image) this.meta.updateTag({ property: 'og:image', content: data.image });
    else this.meta.removeTag("property='og:image'");

    if (data.noIndex) this.meta.updateTag({ name: 'robots', content: 'noindex' });
    else this.meta.removeTag("name='robots'");

    const url = this.document.location?.href;
    if (url) this.meta.updateTag({ property: 'og:url', content: url });
  }
}
