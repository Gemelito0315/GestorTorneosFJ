import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, describe, expect, it } from 'vitest';
import type { Page, TournamentSummary } from '../../../core/api/api.types';
import { TOURNAMENTS_URL } from '../../tournaments/tournaments-api';
import { Home } from './home';

const emptyPage = (): Page<TournamentSummary> => ({
  items: [],
  total: 0,
  page: 1,
  limit: 4,
  totalPages: 1,
});

function sampleTournament(overrides: Partial<TournamentSummary>): TournamentSummary {
  return {
    id: 1,
    name: 'Torneo Real',
    venue: 'Club Central',
    startDate: '2026-12-18',
    endDate: '2026-12-20',
    status: 'EN_CURSO',
    playerCount: 16,
    formatSummary: '4 grupos · eliminación',
    hasFixture: true,
    ...overrides,
  };
}

describe('Home (inicio público)', () => {
  let http: HttpTestingController;

  afterEach(() => {
    http?.verify();
  });

  function setup() {
    TestBed.configureTestingModule({
      imports: [Home],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(Home);
    fixture.detectChanges();
    return fixture;
  }

  function flushHome(
    enCurso: Page<TournamentSummary>,
    proximos: Page<TournamentSummary>,
    finalizados: Page<TournamentSummary>,
  ) {
    http
      .expectOne((r) => r.url === TOURNAMENTS_URL && r.params.get('status') === 'EN_CURSO')
      .flush(enCurso);
    http
      .expectOne((r) => r.url === TOURNAMENTS_URL && r.params.get('status') === 'PROGRAMADO')
      .flush(proximos);
    http
      .expectOne((r) => r.url === TOURNAMENTS_URL && r.params.get('status') === 'FINALIZADO')
      .flush(finalizados);
  }

  it('no muestra datos de ejemplo ni promedios/mayor serie, y refleja 0 cuando no hay torneos', async () => {
    const fixture = setup();
    flushHome(emptyPage(), emptyPage(), emptyPage());
    await fixture.whenStable();
    fixture.detectChanges();

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).not.toContain('Datos de ejemplo');
    expect(text).not.toContain('Abierto de la Ciudad');
    expect(text).not.toContain('1.236');
    expect(text.toLowerCase()).not.toContain('promedio');
    expect(text.toLowerCase()).not.toContain('mayor serie');
    expect(text).toContain('No hay torneos publicados en este momento');
  });

  it('muestra los conteos reales y los torneos publicados recibidos de la API', async () => {
    const fixture = setup();
    flushHome(
      { ...emptyPage(), total: 1, items: [sampleTournament({ id: 9, name: 'Copa Navideña', status: 'EN_CURSO' })] },
      { ...emptyPage(), total: 2, items: [sampleTournament({ id: 10, name: 'Abierto Paipa', status: 'PROGRAMADO' })] },
      { ...emptyPage(), total: 3, items: [sampleTournament({ id: 7, name: 'Torneo Anual', status: 'FINALIZADO' })] },
    );
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const text = el.textContent ?? '';
    expect(text).toContain('1 torneo en curso');
    expect(text).toContain('Copa Navideña');
    expect(text).toContain('Abierto Paipa');
    expect(text).toContain('Torneo Anual');

    const values = Array.from(el.querySelectorAll('.stat__value')).map((n) => n.textContent?.trim());
    expect(values).toEqual(['1', '2', '3', '6']);
  });
});
