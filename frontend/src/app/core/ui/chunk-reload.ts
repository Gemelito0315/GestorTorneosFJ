import { DOCUMENT, LocationStrategy, isPlatformBrowser } from '@angular/common';
import { Injectable, PLATFORM_ID, inject } from '@angular/core';
import { NavigationEnd, type NavigationError, Router } from '@angular/router';
import { filter } from 'rxjs';
import { ToastService } from './toast.service';

/** Ruta que ya se intentó abrir recargando la página (evita un ciclo de recargas). */
export const CHUNK_RELOAD_KEY = 'billar.chunk-reload';

export const NEW_VERSION_MESSAGE = 'Hay una nueva versión, recarga la página.';

/**
 * Error al cargar un chunk de una ruta lazy. Pasa cuando se publica una versión nueva y la pestaña
 * abierta pide un archivo con el hash viejo, que ya no existe. Cada navegador lo dice distinto.
 */
export function isChunkLoadError(error: unknown): boolean {
  const message = error instanceof Error ? `${error.name} ${error.message}` : String(error ?? '');
  return /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|ChunkLoadError|Loading chunk [\w-]+ failed/i.test(
    message,
  );
}

/**
 * Si falla la carga de un chunk: recarga la página UNA vez hacia la ruta que se intentaba abrir.
 * Si después de recargar vuelve a fallar, muestra un aviso en vez de recargar otra vez.
 * La marca vive en sessionStorage y se borra con la primera navegación que termina bien.
 */
@Injectable({ providedIn: 'root' })
export class ChunkReload {
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly window = inject(DOCUMENT).defaultView;
  private readonly locationStrategy = inject(LocationStrategy);
  private readonly toast = inject(ToastService);

  /** Borra la marca después de cada navegación exitosa (una versión nueva futura puede recargar otra vez). */
  watch(router: Router): void {
    if (!this.isBrowser) return;
    router.events.pipe(filter((e) => e instanceof NavigationEnd)).subscribe(() => this.forget());
  }

  /** true si era un error de chunk (y ya se manejó). */
  handle(error: NavigationError): boolean {
    if (!this.isBrowser || !this.window || !isChunkLoadError(error.error)) return false;
    const target = this.locationStrategy.prepareExternalUrl(error.url);
    // Ya se recargó una vez y sigue fallando (o no hay dónde guardar la marca): avisar, no insistir
    if (this.read() === target || !this.write(target)) {
      this.forget();
      this.notify(target);
      return true;
    }
    this.window.location.assign(target);
    return true;
  }

  private notify(target: string): void {
    this.toast.info(NEW_VERSION_MESSAGE, {
      durationMs: null,
      action: { label: 'Recargar', run: () => this.window?.location.assign(target) },
    });
  }

  private read(): string | null {
    try {
      return this.window?.sessionStorage.getItem(CHUNK_RELOAD_KEY) ?? null;
    } catch {
      return null;
    }
  }

  /** false = sessionStorage bloqueado: sin la marca, recargar podría repetirse sin fin. */
  private write(value: string): boolean {
    try {
      this.window?.sessionStorage.setItem(CHUNK_RELOAD_KEY, value);
      return this.window?.sessionStorage.getItem(CHUNK_RELOAD_KEY) === value;
    } catch {
      return false;
    }
  }

  private forget(): void {
    try {
      this.window?.sessionStorage.removeItem(CHUNK_RELOAD_KEY);
    } catch {
      /* ignorar */
    }
  }
}
