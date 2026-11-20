import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { AdminTournamentDetail, TournamentGroup, TournamentPhase, TournamentShift } from '../../../core/api/api.types';
import { ShiftDrawPanel } from '../../admin/tournaments/shift-draw-panel';
import { formatShiftTitle } from '../../matches/match-format';
import { ADMIN_TOURNAMENTS_URL } from '../tournaments-api';
import { PhaseView } from './phase-view';

const shift = (id: number, startsAt: string, extra: Partial<TournamentShift> = {}): TournamentShift => ({
  id,
  startsAt,
  tables: [{ venueId: 'v1', venueName: 'Club Central', tables: [1] }],
  tableCount: 1,
  groupsDrawnAt: '2026-11-19T12:00:00.000Z',
  playerCount: 8,
  groupCount: 2,
  groupRange: null,
  tableWarning: null,
  started: false,
  ...extra,
});

const group = (id: number, shiftId: number, table: TournamentGroup['table']): TournamentGroup => ({
  id,
  name: `Grupo ${id}`,
  shiftId,
  number: id,
  table,
  complete: false,
  players: [],
  standings: [],
});

const shifts = [
  shift(10, '2026-11-20T19:00:00.000Z', { groupRange: { first: 1, last: 2 }, tableWarning: '2 grupos y 1 mesa: 1 grupo comparte mesa y juega después del otro grupo de esa mesa.' }),
  shift(20, '2026-11-21T00:00:00.000Z', { groupsDrawnAt: null, groupCount: 0, playerCount: 9 }),
];

const phase: TournamentPhase = {
  id: 1,
  order: 1,
  name: 'Fase de grupos',
  type: 'GRUPOS',
  settings: {},
  groups: [
    group(1, 10, { venueName: 'Club Central', tableNumber: 1, turn: 1, after: null }),
    group(2, 10, { venueName: 'Club Central', tableNumber: 1, turn: 2, after: 'Grupo 1' }),
  ],
  matches: [],
  rounds: [],
};

// jsdom no implementa <dialog>.showModal()/close(): se simulan con el atributo "open"
beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
});

describe('formatShiftTitle', () => {
  it('día, fecha y hora del club', () => {
    expect(formatShiftTitle('2026-11-20T19:00:00.000Z')).toBe('Viernes 20 de noviembre · 2:00 p. m.');
  });
});

describe('PhaseView con turnos', () => {
  it('muestra una sección por turno, con la mesa de cada grupo y quién comparte mesa', () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(PhaseView);
    fixture.componentRef.setInput('phase', phase);
    fixture.componentRef.setInput('shifts', shifts);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;

    const heads = [...el.querySelectorAll('.shift-head')].map((h) => [h.querySelector('h3')!.textContent!.trim(), h.querySelector('p')!.textContent!.trim()]);
    expect(heads).toEqual([
      ['Viernes 20 de noviembre · 2:00 p. m.', 'Grupos 1–2 · 1 mesa'],
      ['Viernes 20 de noviembre · 7:00 p. m.', 'Grupos por sortear · 9 inscritos · 1 mesa'],
    ]);
    const where = [...el.querySelectorAll('.group__where')].map((w) => [...w.querySelectorAll('span')].map((s) => s.textContent!.trim()));
    expect(where).toEqual([['Mesa 1 · Club Central'], ['Mesa 1 · Club Central', 'Después del Grupo 1']]);
  });

  it('sin turnos, los grupos van sin títulos', () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(PhaseView);
    fixture.componentRef.setInput('phase', { ...phase, groups: phase.groups.map((g) => ({ ...g, shiftId: null, table: null })) });
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelectorAll('.shift-head')).toHaveLength(0);
    expect(el.querySelectorAll('app-group-card')).toHaveLength(2);
  });
});

describe('ShiftDrawPanel', () => {
  function render() {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const fixture = TestBed.createComponent(ShiftDrawPanel);
    const tournament = {
      id: 7,
      hasFixture: true,
      shifts,
      shiftStatus: { count: 2, pendingShifts: 1, unassigned: 0 },
      allowedActions: { drawShift: true },
    } as unknown as AdminTournamentDetail;
    fixture.componentRef.setInput('tournament', tournament);
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement, http: TestBed.inject(HttpTestingController) };
  }

  it('deja a la vista el aviso de mesas compartidas y el estado de cada turno', () => {
    const { el } = render();
    const cards = [...el.querySelectorAll('.shift')];
    expect(cards[0].querySelector('.warn')?.textContent).toContain('2 grupos y 1 mesa');
    expect(cards[0].querySelector('.badge')?.textContent?.trim()).toBe('Grupos 1–2');
    expect(cards[1].querySelector('.badge')?.textContent?.trim()).toBe('Sin sortear');
    expect(cards[1].querySelector('button')?.textContent).toContain('Sortear grupos');
  });

  it('volver a sortear manteniendo la cantidad de grupos', async () => {
    const { fixture, el, http } = render();
    const changed = vi.fn();
    fixture.componentInstance.changed.subscribe(changed);
    (el.querySelectorAll('.shift button')[0] as HTMLButtonElement).click();
    fixture.detectChanges();
    const keep = el.querySelector('.keep input') as HTMLInputElement;
    keep.click();
    fixture.detectChanges();
    const confirm = [...el.querySelectorAll('[modal-actions] button')].find((b) => b.textContent?.includes('Sortear')) as HTMLButtonElement;
    confirm.click();

    const req = http.expectOne(`${ADMIN_TOURNAMENTS_URL}/7/shifts/10/draw`);
    expect(req.request.body).toEqual({ keepGroupCount: true });
    req.flush({ tableWarning: null });
    await fixture.whenStable();
    expect(changed).toHaveBeenCalled();
  });
});
