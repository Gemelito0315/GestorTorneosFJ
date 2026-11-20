import { DOCUMENT, LocationStrategy } from '@angular/common';
import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NavigationEnd, NavigationError, type Router } from '@angular/router';
import { Subject } from 'rxjs';
import { CHUNK_RELOAD_KEY, ChunkReload, NEW_VERSION_MESSAGE, isChunkLoadError } from './chunk-reload';
import { ToastService } from './toast.service';

const CHUNK_ERROR = new TypeError(
  'Failed to fetch dynamically imported module: http://localhost:4200/chunk-ABC123.js',
);

function navError(url: string, error: unknown = CHUNK_ERROR) {
  return new NavigationError(1, url, error);
}

/** Memoria con la interfaz de sessionStorage (o una que falla, como en modo privado estricto). */
function fakeStorage(blocked = false): Storage {
  const data = new Map<string, string>();
  const guard = () => {
    if (blocked) throw new DOMException('bloqueado', 'SecurityError');
  };
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    key: (i: number) => [...data.keys()][i] ?? null,
    getItem: (k: string) => (guard(), data.get(k) ?? null),
    setItem: (k: string, v: string) => (guard(), void data.set(k, v)),
    removeItem: (k: string) => (guard(), void data.delete(k)),
  };
}

function setup({ platform = 'browser', blocked = false } = {}) {
  const assign = vi.fn();
  const storage = fakeStorage(blocked);
  TestBed.configureTestingModule({
    providers: [
      { provide: PLATFORM_ID, useValue: platform },
      { provide: DOCUMENT, useValue: { defaultView: { location: { assign }, sessionStorage: storage } } },
      // Con <base href="/app/"> la ruta se recarga con el prefijo
      { provide: LocationStrategy, useValue: { prepareExternalUrl: (url: string) => `/app${url}` } },
    ],
  });
  return { service: TestBed.inject(ChunkReload), toasts: TestBed.inject(ToastService), assign, storage };
}

describe('isChunkLoadError', () => {
  it('reconoce el mensaje de cada navegador', () => {
    expect(isChunkLoadError(CHUNK_ERROR)).toBe(true); // Chrome
    expect(isChunkLoadError(new TypeError('error loading dynamically imported module'))).toBe(true); // Firefox
    expect(isChunkLoadError(new TypeError('Importing a module script failed.'))).toBe(true); // Safari
    expect(isChunkLoadError(Object.assign(new Error('Loading chunk 42 failed.'), { name: 'ChunkLoadError' }))).toBe(true);
  });

  it('no confunde otros errores', () => {
    expect(isChunkLoadError(new Error('Cannot read properties of undefined'))).toBe(false);
    expect(isChunkLoadError(null)).toBe(false);
  });
});

describe('ChunkReload', () => {
  it('la primera vez recarga la página hacia la ruta que se intentaba abrir', () => {
    const { service, assign, storage, toasts } = setup();
    expect(service.handle(navError('/admin/torneos/3'))).toBe(true);
    expect(assign).toHaveBeenCalledExactlyOnceWith('/app/admin/torneos/3');
    expect(storage.getItem(CHUNK_RELOAD_KEY)).toBe('/app/admin/torneos/3');
    expect(toasts.toasts()).toEqual([]);
  });

  it('si después de recargar vuelve a fallar, avisa en vez de recargar otra vez', () => {
    const { service, assign, storage, toasts } = setup();
    service.handle(navError('/admin/torneos/3'));
    assign.mockClear();

    // La página recargada intenta la misma ruta y vuelve a fallar
    expect(service.handle(navError('/admin/torneos/3'))).toBe(true);
    expect(assign).not.toHaveBeenCalled();
    const [toast] = toasts.toasts();
    expect(toast.message).toBe(NEW_VERSION_MESSAGE);
    expect(storage.getItem(CHUNK_RELOAD_KEY)).toBeNull();

    // El botón del aviso recarga a mano
    toast.action!.run();
    expect(assign).toHaveBeenCalledExactlyOnceWith('/app/admin/torneos/3');
  });

  it('una navegación exitosa borra la marca: una versión nueva futura puede recargar otra vez', () => {
    const { service, assign, storage } = setup();
    const events = new Subject<unknown>();
    service.watch({ events } as unknown as Router);

    service.handle(navError('/admin'));
    events.next(new NavigationEnd(2, '/admin', '/admin'));
    expect(storage.getItem(CHUNK_RELOAD_KEY)).toBeNull();

    assign.mockClear();
    service.handle(navError('/admin'));
    expect(assign).toHaveBeenCalledOnce();
  });

  it('otra ruta que falla también recarga una vez', () => {
    const { service, assign } = setup();
    service.handle(navError('/admin'));
    service.handle(navError('/ranking'));
    expect(assign).toHaveBeenCalledTimes(2);
  });

  it('sin sessionStorage no recarga (no habría cómo cortar el ciclo): avisa', () => {
    const { service, assign, toasts } = setup({ blocked: true });
    expect(service.handle(navError('/admin'))).toBe(true);
    expect(assign).not.toHaveBeenCalled();
    expect(toasts.toasts()[0].message).toBe(NEW_VERSION_MESSAGE);
  });

  it('ignora los errores que no son de chunks', () => {
    const { service, assign } = setup();
    expect(service.handle(navError('/admin', new Error('otro error')))).toBe(false);
    expect(assign).not.toHaveBeenCalled();
  });

  it('en el servidor (SSR) no hace nada', () => {
    const { service, assign } = setup({ platform: 'server' });
    expect(service.handle(navError('/admin'))).toBe(false);
    service.watch({ events: new Subject() } as unknown as Router);
    expect(assign).not.toHaveBeenCalled();
  });
});
