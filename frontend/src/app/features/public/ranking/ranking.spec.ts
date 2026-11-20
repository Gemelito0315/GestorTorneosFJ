import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RANKING_URL, type RankingPage } from '../../stats/stats-api';
import { RankingPageComponent } from './ranking';

const ranking = (over: Partial<RankingPage> = {}): RankingPage => ({
  type: 'PROMEDIO',
  minMatches: 5,
  items: [
    { position: 1, player: { id: 3, name: 'Óscar Muñoz', city: 'Medellín', photoUrl: null }, average: 0.837, caroms: 144, innings: 172, highRun: 6, matches: 7 },
    { position: 2, player: { id: 8, name: 'Camilo Rodríguez', city: 'Bogotá', photoUrl: null }, average: 0.75, caroms: 150, innings: 200, highRun: 6, matches: 5 },
  ],
  total: 2,
  page: 1,
  limit: 20,
  totalPages: 1,
  ...over,
});

describe('Ranking (página pública)', () => {
  let http: HttpTestingController;
  let router: Router;

  function render(query: Record<string, string> = {}) {
    TestBed.configureTestingModule({ providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()] });
    http = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    const fixture = TestBed.createComponent(RankingPageComponent);
    for (const [k, v] of Object.entries(query)) fixture.componentRef.setInput(k, v);
    fixture.detectChanges();
    TestBed.tick();
    return fixture;
  }

  /** Responde ciudades y torneos (filtros). */
  const flushFilters = () => {
    http.match((r) => r.url.endsWith('/players/cities')).forEach((r) => r.flush([{ name: 'Bogotá', count: 3 }]));
    http.match((r) => r.url.endsWith('/tournaments')).forEach((r) =>
      r.flush({ items: [{ id: 6, name: 'Copa Demo', status: 'EN_CURSO' }, { id: 7, name: 'Próximo', status: 'PROGRAMADO' }], total: 2, page: 1, limit: 50, totalPages: 1 }),
    );
  };

  afterEach(() => {
    http.match(() => true).forEach((r) => r.flush(r.request.url === RANKING_URL ? ranking() : []));
  });

  it('filtra por categoría y la muestra junto a la ciudad', async () => {
    const fixture = render({ categoria: 'SEGUNDA_ASCENSO' });
    const req = http.expectOne((r) => r.url === RANKING_URL);
    expect(req.request.params.get('category')).toBe('SEGUNDA_ASCENSO');
    const r = ranking();
    r.items[0].player.category = 'SEGUNDA_ASCENSO';
    req.flush(r);
    flushFilters();
    await fixture.whenStable();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.who__sub')?.textContent).toContain('Segunda Ascenso');
    expect((el.querySelector('select[name=categoria]') as HTMLSelectElement).value).toBe('SEGUNDA_ASCENSO');
  });

  it('lee tipo, torneo, ciudad y página de la URL y los manda a la API', async () => {
    const fixture = render({ tipo: 'serie', torneo: '6', ciudad: 'Bogotá', pagina: '2' });
    const req = http.expectOne((r) => r.url === RANKING_URL);
    expect(req.request.params.get('type')).toBe('SERIE');
    expect(req.request.params.get('tournamentId')).toBe('6');
    expect(req.request.params.get('city')).toBe('Bogotá');
    expect(req.request.params.get('page')).toBe('2');
    req.flush(ranking({ type: 'SERIE', minMatches: null }));
    flushFilters();
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.segmented__btn.is-active')?.textContent).toContain('Mayor serie');
    expect(el.querySelector('.hint')).toBeNull(); // la serie no tiene mínimo de partidas
    // Los torneos sin jugar (PROGRAMADO) no aparecen en el filtro
    expect([...el.querySelectorAll('select[name=torneo] option')].map((o) => o.textContent?.trim())).toEqual(['Todos los torneos', 'Copa Demo']);
  });

  it('promedio general: avisa el mínimo de partidas y enlaza cada jugador', async () => {
    const fixture = render();
    const req = http.expectOne((r) => r.url === RANKING_URL);
    expect(req.request.params.get('type')).toBe('PROMEDIO');
    req.flush(ranking());
    flushFilters();
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.hint')?.textContent).toContain('al menos 5 partidas');
    const rows = el.querySelectorAll('.row-item');
    expect(rows).toHaveLength(2);
    expect(rows[0].querySelector('.value')?.textContent).toContain('0,837');
    expect(rows[0].querySelector('a')?.getAttribute('href')).toBe('/jugadores/3');
  });

  it('al cambiar un filtro lo pone en la URL y vuelve a la página 1', async () => {
    const fixture = render({ pagina: '3' });
    http.expectOne((r) => r.url === RANKING_URL).flush(ranking());
    flushFilters();
    await fixture.whenStable();
    fixture.detectChanges();
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const select = (fixture.nativeElement as HTMLElement).querySelector('select[name=ciudad]') as HTMLSelectElement;
    select.value = 'Bogotá';
    select.dispatchEvent(new Event('change'));
    expect(navigate).toHaveBeenCalledWith([], { queryParams: { ciudad: 'Bogotá', pagina: null }, queryParamsHandling: 'merge' });
  });
});
