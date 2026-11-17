import { RenderMode, ServerRoute } from '@angular/ssr';

/**
 * Cómo se renderiza cada ruta:
 *  - Páginas públicas → en el servidor (SSR): buen SEO y carga rápida en celular.
 *  - Login, cambio de contraseña y paneles → solo en el navegador: dependen de la
 *    sesión (guardada en el navegador) y no necesitan SEO.
 */
export const serverRoutes: ServerRoute[] = [
  { path: '', renderMode: RenderMode.Server },
  { path: 'torneos', renderMode: RenderMode.Server },
  { path: 'torneos/:id', renderMode: RenderMode.Server },
  { path: 'jugadores', renderMode: RenderMode.Server },
  { path: 'jugadores/:id', renderMode: RenderMode.Server },
  { path: 'jugadores/:id/comparar', renderMode: RenderMode.Server },
  { path: 'ranking', renderMode: RenderMode.Server },
  { path: '**', renderMode: RenderMode.Client },
];
