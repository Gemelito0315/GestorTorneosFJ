import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { PLAYERS_URL } from '../../players/players-api';
import { PlayersSearch } from './players-search';

const page = (items: { id: number; name: string; city: string }[]) => ({
  items: items.map((p) => ({ ...p, photoUrl: null })),
  total: items.length,
  page: 1,
  limit: 12,
  totalPages: 1,
});

describe('PlayersSearch (búsqueda pública)', () => {
  let http: HttpTestingController;
  let router: Router;

  async function render(query: { q?: string; ciudad?: string; categoria?: string; pagina?: string } = {}) {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    const fixture = TestBed.createComponent(PlayersSearch);
    for (const [key, value] of Object.entries(query)) fixture.componentRef.setInput(key, value);
    fixture.detectChanges();
    // Ejecuta los efectos para que httpResource lance sus peticiones.
    // (No se espera whenStable aquí: la app sigue "ocupada" hasta responder las peticiones.)
    TestBed.tick();
    return fixture;
  }

  afterEach(() => {
    vi.useRealTimers();
    // Responde lo que quede pendiente para no dejar la app "ocupada" entre tests
    http.match(() => true).forEach((req) => req.flush(req.request.url.endsWith('/cities') ? [] : page([])));
  });

  it('lee la búsqueda de la URL y la envía a la API', async () => {
    const fixture = await render({ q: 'jose', ciudad: 'Bogotá', pagina: '2' });

    const req = http.expectOne((r) => r.url === PLAYERS_URL);
    expect(req.request.params.get('search')).toBe('jose');
    expect(req.request.params.get('city')).toBe('Bogotá');
    expect(req.request.params.get('page')).toBe('2');
    req.flush(page([{ id: 1, name: 'José Pérez', city: 'Bogotá' }]));
    http.expectOne(`${PLAYERS_URL}/cities`).flush([{ name: 'Bogotá', count: 1 }]);
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.player-card__name')?.textContent).toContain('José Pérez');
    expect((el.querySelector('input[type=search]') as HTMLInputElement).value).toBe('jose');
    expect(el.querySelector('.player-card')?.getAttribute('href')).toBe('/jugadores/1');
  });

  it('al escribir actualiza la URL (tras una pausa) y vuelve a la página 1', async () => {
    const fixture = await render({ pagina: '3' });
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    vi.useFakeTimers();

    const input = (fixture.nativeElement as HTMLElement).querySelector('input[type=search]') as HTMLInputElement;
    input.value = 'martin';
    input.dispatchEvent(new Event('input'));
    expect(navigate).not.toHaveBeenCalled(); // espera a que deje de escribir
    vi.advanceTimersByTime(400);

    expect(navigate).toHaveBeenCalledWith(['/jugadores'], {
      queryParams: { q: 'martin', pagina: null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  });

  it('al elegir ciudad la pone en la URL', async () => {
    const fixture = await render();
    http.expectOne(`${PLAYERS_URL}/cities`).flush([{ name: 'Cali', count: 2 }]);
    http.expectOne((r) => r.url === PLAYERS_URL).flush(page([]));
    await fixture.whenStable();
    fixture.detectChanges();
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);

    const select = (fixture.nativeElement as HTMLElement).querySelector('select') as HTMLSelectElement;
    select.value = 'Cali';
    select.dispatchEvent(new Event('change'));

    expect(navigate).toHaveBeenCalledWith(['/jugadores'], {
      queryParams: { ciudad: 'Cali', pagina: null },
      queryParamsHandling: 'merge',
      replaceUrl: false,
    });
  });

  it('filtra por categoría (de la URL) y muestra la categoría de cada jugador', async () => {
    const fixture = await render({ categoria: 'primera' });
    const req = http.expectOne((r) => r.url === PLAYERS_URL);
    expect(req.request.params.get('category')).toBe('PRIMERA');
    req.flush({ ...page([]), items: [{ id: 4, name: 'Ana Ruiz', city: 'Cali', category: 'PRIMERA', photoUrl: null }], total: 1 });
    http.expectOne(`${PLAYERS_URL}/cities`).flush([]);
    await fixture.whenStable();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.player-card .badge')?.textContent).toContain('Primera');
    expect(el.querySelector('.summary')?.textContent).toContain('de Primera');

    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const select = el.querySelector('select[name=categoria]') as HTMLSelectElement;
    select.value = 'ELITE';
    select.dispatchEvent(new Event('change'));
    expect(navigate).toHaveBeenCalledWith(['/jugadores'], {
      queryParams: { categoria: 'ELITE', pagina: null },
      queryParamsHandling: 'merge',
      replaceUrl: false,
    });
  });

  it('ignora una categoría que no existe', async () => {
    await render({ categoria: 'cuarta' });
    expect(http.expectOne((r) => r.url === PLAYERS_URL).request.params.has('category')).toBe(false);
  });

  it('muestra un mensaje cuando no hay resultados', async () => {
    const fixture = await render({ q: 'zzz' });
    http.expectOne((r) => r.url === PLAYERS_URL).flush(page([]));
    http.expectOne(`${PLAYERS_URL}/cities`).flush([]);
    await fixture.whenStable();
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('No encontramos jugadores');
  });
});
