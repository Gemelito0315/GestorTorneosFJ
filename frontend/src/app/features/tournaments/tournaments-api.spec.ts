import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import type { TournamentConfig } from '../../core/api/api.types';
import { ADMIN_TOURNAMENTS_URL, TOURNAMENTS_URL, TournamentsApi } from './tournaments-api';

describe('TournamentsApi', () => {
  let api: TournamentsApi;
  let http: HttpTestingController;
  const config = { version: 1, rules: {}, phases: [] } as unknown as TournamentConfig;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    api = TestBed.inject(TournamentsApi);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it('validateConfig envía el formato y la cantidad de jugadores de prueba', async () => {
    const promise = api.validateConfig(config, 16);
    const req = http.expectOne(`${TOURNAMENTS_URL}/validate-config`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ config, playerCount: 16 });
    req.flush({ valid: true, errors: [], warnings: [], summary: { playerCount: 16, phases: [], totalMatches: 0 } });
    expect((await promise).valid).toBe(true);
  });

  it('create junta datos generales y formato', async () => {
    const promise = api.create({ name: 'Copa', startDate: '2026-12-01' }, config);
    const req = http.expectOne(TOURNAMENTS_URL);
    expect(req.request.body).toEqual({ name: 'Copa', startDate: '2026-12-01', config });
    req.flush({ id: 9 });
    await promise;
  });

  it('fixture, estado y grupos usan las rutas correctas', async () => {
    const gen = api.generateFixture(3);
    http.expectOne({ method: 'POST', url: `${TOURNAMENTS_URL}/3/fixture` }).flush({});
    await gen;

    const status = api.changeStatus(3, 'PROGRAMADO');
    const s = http.expectOne({ method: 'PATCH', url: `${TOURNAMENTS_URL}/3/status` });
    expect(s.request.body).toEqual({ status: 'PROGRAMADO' });
    s.flush({});
    await status;

    const swap = api.swapPlayers(3, 10, 20);
    const w = http.expectOne(`${TOURNAMENTS_URL}/3/groups/swap`);
    expect(w.request.body).toEqual({ enrollmentIdA: 10, enrollmentIdB: 20 });
    w.flush({});
    await swap;
  });

  it('inscripciones: inscribir, actualizar siembra y retirar', async () => {
    const enroll = api.enroll(3, 7, { seed: 1, shiftId: 4 });
    const req = http.expectOne({ method: 'POST', url: `${TOURNAMENTS_URL}/3/players` });
    expect(req.request.body).toEqual({ playerId: 7, seed: 1, shiftId: 4 });
    req.flush({ enrollment: { id: 1 }, fixtureDiscarded: false });
    await enroll;

    const update = api.updateEnrollment(3, 1, { seed: null });
    http.expectOne({ method: 'PATCH', url: `${TOURNAMENTS_URL}/3/players/1` }).flush({ enrollment: {}, fixtureDiscarded: true });
    expect((await update).fixtureDiscarded).toBe(true);

    const withdraw = api.withdraw(3, 1);
    http.expectOne({ method: 'DELETE', url: `${TOURNAMENTS_URL}/3/players/1` }).flush({ enrollment: {}, fixtureDiscarded: false });
    await withdraw;
  });

  it('turnos: crear, editar, eliminar y sortear', async () => {
    const shift = { startsAt: '2026-11-20T14:00:00-05:00', tables: [{ venueId: 'v1', tables: [1, 2] }] };
    const create = api.createShift(3, shift);
    const c = http.expectOne({ method: 'POST', url: `${ADMIN_TOURNAMENTS_URL}/3/shifts` });
    expect(c.request.body).toEqual(shift);
    c.flush({});
    await create;

    const update = api.updateShift(3, 8, { startsAt: shift.startsAt });
    const u = http.expectOne({ method: 'PATCH', url: `${ADMIN_TOURNAMENTS_URL}/3/shifts/8` });
    expect(u.request.body).toEqual({ startsAt: shift.startsAt });
    u.flush({});
    await update;

    const remove = api.deleteShift(3, 8);
    http.expectOne({ method: 'DELETE', url: `${ADMIN_TOURNAMENTS_URL}/3/shifts/8` }).flush({});
    await remove;

    const draw = api.drawShift(3, 8, true);
    const d = http.expectOne({ method: 'POST', url: `${ADMIN_TOURNAMENTS_URL}/3/shifts/8/draw` });
    expect(d.request.body).toEqual({ keepGroupCount: true });
    d.flush({ tableWarning: '3 grupos y 1 mesa: …' });
    expect((await draw).tableWarning).toContain('3 grupos y 1 mesa');
  });
});
