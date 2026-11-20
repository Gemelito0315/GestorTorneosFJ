import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ADMIN_TOURNAMENTS_URL, TournamentsApi } from '../../tournaments/tournaments-api';
import { CheckInPage } from './check-in-page';

const player = (id: number, name: string) => ({ id, name, city: 'Bogotá', category: null, photoUrl: null });
const enrollment = (id: number, name: string, checkInStatus: string, shiftId = 1, withdrawnAt: string | null = null) => ({
  id, seed: null, targetPoints: null, category: null, hasPlayed: false, createdAt: '', withdrawnAt, withdrawReason: null,
  shiftId, checkInStatus, checkedInAt: null, player: player(id + 100, name),
});

/** Dos turnos: el de la tarde ya sorteado (Bruno presente, Carla sin confirmar, Diana ausente). */
const detail = (over: Record<string, unknown> = {}) => ({
  id: 9, name: 'Nacional', status: 'EN_CURSO', hasFixture: true,
  allowedActions: { checkIn: true, drawShift: true },
  shifts: [
    { id: 1, startsAt: '2026-12-03T19:00:00.000Z', groupsDrawnAt: '2026-12-03T18:00:00.000Z', checkInClosedAt: null, playerCount: 3, checkIn: { present: 1, absent: 1, pending: 1 } },
    { id: 2, startsAt: '2026-12-04T00:00:00.000Z', groupsDrawnAt: null, checkInClosedAt: null, playerCount: 1, checkIn: { present: 0, absent: 0, pending: 1 } },
  ],
  enrollments: [
    enrollment(1, 'Bruno', 'PRESENTE'),
    enrollment(2, 'Carla', 'PENDIENTE'),
    enrollment(3, 'Diana', 'AUSENTE'),
    enrollment(4, 'Ernesto', 'PENDIENTE', 2),
    enrollment(5, 'Ana', 'PENDIENTE', 1, '2026-12-03T20:00:00.000Z'),
  ],
  ...over,
});

// jsdom no implementa <dialog>.showModal()/close(): se simulan con el atributo "open"
beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
});

describe('CheckInPage', () => {
  let http: HttpTestingController;
  const api = {
    setCheckIn: vi.fn(),
    checkInPreview: vi.fn(),
    closeCheckInPreview: vi.fn(),
    closeCheckIn: vi.fn(),
    reopenCheckIn: vi.fn(),
    drawShift: vi.fn(),
  };

  async function render(body = detail(), turno?: string) {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting(), { provide: TournamentsApi, useValue: api }],
    });
    http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(CheckInPage);
    fixture.componentRef.setInput('id', '9');
    if (turno) fixture.componentRef.setInput('turno', turno);
    fixture.detectChanges();
    TestBed.tick();
    http.expectOne(`${ADMIN_TOURNAMENTS_URL}/9`).flush(body);
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }
  const names = (el: HTMLElement) => [...el.querySelectorAll('.row strong')].map((x) => x.textContent?.trim());
  const button = (el: HTMLElement, label: string) => el.querySelector(`button[aria-label="${label}"]`) as HTMLButtonElement;

  afterEach(() => {
    vi.clearAllMocks();
    http.match(() => true).forEach((r) => r.flush({}));
  });

  it('muestra el turno elegido, el contador sin retirados y la lista por nombre', async () => {
    const { el } = await render();
    expect(names(el)).toEqual(['Ana', 'Bruno', 'Carla', 'Diana']);
    expect(el.querySelector('.summary__count')?.textContent?.replace(/\s+/g, ' ').trim()).toBe('1/3 presentes');
    expect(el.querySelector('.summary__detail')?.textContent).toContain('1 ausente');
    // El retirado no tiene botones
    const ana = el.querySelector('.row[data-status="RETIRADO"]')!;
    expect(ana.querySelector('button')).toBeNull();
  });

  it('?turno= elige otro turno', async () => {
    const { el } = await render(detail(), '2');
    expect(names(el)).toEqual(['Ernesto']);
  });

  it('filtra por estado y busca sin tildes', async () => {
    const { fixture, el } = await render();
    const ausentes = [...el.querySelectorAll('.segmented__btn')].find((b) => b.textContent?.includes('Ausentes')) as HTMLButtonElement;
    ausentes.click();
    fixture.detectChanges();
    expect(names(el)).toEqual(['Diana']);
    (el.querySelector('.segmented__btn') as HTMLButtonElement).click(); // Todos
    const input = el.querySelector('.search input') as HTMLInputElement;
    input.value = 'CARLA';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(names(el)).toEqual(['Carla']);
  });

  it('marcar ausente con el turno sorteado muestra antes qué partidas pasan a W.O.', async () => {
    api.checkInPreview.mockResolvedValue({
      players: [{ enrollmentId: 2, name: 'Carla' }],
      walkovers: [{ matchId: 7, label: 'P3 · Grupo 1', description: 'Gana Bruno por W.O.' }],
      restored: [],
    });
    api.setCheckIn.mockResolvedValue({ ...detail(), changedMatches: 1 });
    const { fixture, el } = await render();
    button(el, 'Ausente: Carla').click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(api.checkInPreview).toHaveBeenCalledWith(9, 2, 'AUSENTE');
    expect(api.setCheckIn).not.toHaveBeenCalled();
    const dialog = el.querySelector('dialog[open]') as HTMLElement;
    expect(dialog.textContent).toContain('Esta partida pasa a W.O. a favor de los rivales');
    expect(dialog.textContent).toContain('P3 · Grupo 1 · Gana Bruno por W.O.');
    ([...dialog.querySelectorAll('button')].find((b) => b.textContent?.includes('Marcar ausente')) as HTMLButtonElement).click();
    await fixture.whenStable();
    expect(api.setCheckIn).toHaveBeenCalledWith(9, 2, 'AUSENTE');
  });

  it('marcar presente sin grupos sorteados no pregunta', async () => {
    api.setCheckIn.mockResolvedValue({ ...detail(), changedMatches: 0 });
    const { fixture, el } = await render(detail(), '2');
    button(el, 'Presente: Ernesto').click();
    await fixture.whenStable();
    expect(api.checkInPreview).not.toHaveBeenCalled();
    expect(api.setCheckIn).toHaveBeenCalledWith(9, 4, 'PRESENTE');
  });

  it('"Marcar el resto como ausentes y cerrar" lista a quiénes y cierra el turno', async () => {
    api.closeCheckInPreview.mockResolvedValue({ players: [{ enrollmentId: 2, name: 'Carla' }], walkovers: [], restored: [] });
    api.closeCheckIn.mockResolvedValue({ ...detail(), changedMatches: 0 });
    const { fixture, el } = await render();
    const close = [...el.querySelectorAll('.summary__actions button')].find((b) => b.textContent?.includes('Marcar el resto')) as HTMLButtonElement;
    close.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(api.closeCheckInPreview).toHaveBeenCalledWith(9, 1);
    const dialog = el.querySelector('dialog[open]') as HTMLElement;
    expect(dialog.textContent).toContain('Queda ausente');
    expect(dialog.textContent).toContain('Carla');
    ([...dialog.querySelectorAll('button')].find((b) => b.textContent?.includes('Cerrar check-in')) as HTMLButtonElement).click();
    await fixture.whenStable();
    expect(api.closeCheckIn).toHaveBeenCalledWith(9, 1);
  });

  it('en borrador no deja hacer check-in', async () => {
    const { el } = await render(detail({ status: 'BORRADOR', allowedActions: { checkIn: false, drawShift: true } }));
    expect(el.textContent).toContain('El check-in se abre cuando el torneo está programado o en curso.');
    expect(el.querySelector('.row__actions')).toBeNull();
  });
});
