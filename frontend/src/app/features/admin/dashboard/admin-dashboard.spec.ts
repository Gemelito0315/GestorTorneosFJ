import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { MatchesApi } from '../../matches/matches-api';
import { makeMatch, side } from '../../matches/testing';
import { ADMIN_TOURNAMENTS_URL, TOURNAMENTS_URL } from '../../tournaments/tournaments-api';
import { AdminDashboard } from './admin-dashboard';

const list = {
  items: [
    { id: 7, name: 'Relámpago', status: 'PROGRAMADO' },
    { id: 6, name: 'Copa Demo', status: 'EN_CURSO' },
  ],
  total: 2, page: 1, limit: 50, totalPages: 1,
};

/** Torneo con dos sedes; P5 está en juego en la mesa 1 de Club Sur y P6 lista para llamar. */
const detail = () => ({
  id: 6, name: 'Copa Demo', status: 'EN_CURSO', venue: null, playerCount: 4,
  venues: [
    { id: 'n', name: 'Club Norte', tableCount: 2 },
    { id: 's', name: 'Club Sur', tableCount: 1 },
  ],
  phases: [{
    id: 1, matches: [
      makeMatch({ id: 5, order: 5, status: 'EN_JUEGO', tableNumber: 1, venueName: 'club sur', a: side(1, 'Ana'), b: side(2, 'Beto') }),
      makeMatch({ id: 6, order: 6, status: 'PENDIENTE', a: side(3, 'Caro'), b: side(4, 'Dani') }),
    ],
  }],
});

// jsdom no implementa <dialog>.showModal()/close(): se simulan con el atributo "open"
beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
});

describe('AdminDashboard (mesa de control)', () => {
  let http: HttpTestingController;
  const api = { schedule: vi.fn().mockResolvedValue({}), setStatus: vi.fn().mockResolvedValue({}) };

  async function render() {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting(), { provide: MatchesApi, useValue: api }],
    });
    http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(AdminDashboard);
    fixture.detectChanges();
    TestBed.tick();
    http.expectOne((r) => r.url === TOURNAMENTS_URL).flush(list);
    // La lista llega → el effect elige el torneo → recién ahí se pide su detalle
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
    TestBed.tick();
    http.expectOne(`${ADMIN_TOURNAMENTS_URL}/6`).flush(detail());
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  afterEach(() => {
    vi.clearAllMocks();
    http.match(() => true).forEach((r) => r.flush({}));
  });

  it('elige el torneo EN_CURSO y el selector lo refleja (no el primero de la lista)', async () => {
    const { el } = await render();
    const select = el.querySelector('.tournament-selector select') as HTMLSelectElement;
    expect(select.selectedOptions[0].textContent).toContain('Copa Demo');
    expect(el.querySelector('.kpi__title')?.textContent).toContain('Copa Demo');
  });

  it('agrupa las mesas por sede: la partida en juego aparece en Club Sur, no en Club Norte', async () => {
    const { el } = await render();
    const groups = [...el.querySelectorAll('.venue-group')] as HTMLElement[];
    expect(groups.map((g) => g.querySelector('h3')?.textContent?.trim())).toEqual(['Club Norte', 'Club Sur']);
    expect(groups[0].querySelectorAll('.table-card.is-busy')).toHaveLength(0);
    expect(groups[1].querySelector('.table-card.is-busy')?.textContent).toContain('Ana');
  });

  it('llamar una partida a una mesa pide confirmación antes de ponerla en juego', async () => {
    const { fixture, el } = await render();
    const select = el.querySelector('.venue-group .table-card__empty select') as HTMLSelectElement;
    select.value = '6';
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    expect(api.setStatus).not.toHaveBeenCalled();
    const dialog = el.querySelector('dialog[open]') as HTMLElement;
    expect(dialog.textContent).toContain('P6: Caro vs Dani');
    expect(dialog.textContent).toContain('Mesa 1');
    expect(dialog.textContent).toContain('Club Norte');

    (dialog.querySelector('.btn--primary') as HTMLButtonElement).click();
    // (después recarga el detalle: no se espera whenStable con esa petición pendiente)
    await new Promise((resolve) => setTimeout(resolve));
    expect(api.schedule).toHaveBeenCalledWith(6, { tableNumber: 1, venueName: 'Club Norte' });
    expect(api.setStatus).toHaveBeenCalledWith(6, 'EN_JUEGO');
  });

  it('cancelar la confirmación no cambia nada', async () => {
    const { fixture, el } = await render();
    const select = el.querySelector('.venue-group .table-card__empty select') as HTMLSelectElement;
    select.value = '6';
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    (el.querySelector('dialog[open] .btn--ghost') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(api.schedule).not.toHaveBeenCalled();
    expect(api.setStatus).not.toHaveBeenCalled();
    expect(el.querySelector('dialog[open]')).toBeNull();
  });
});
