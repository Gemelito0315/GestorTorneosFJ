/**
 * e2e de turnos (parte 4 del plan): horarios de grupos, inscripción con turno, sorteo por turno con
 * numeración global y mesas, bloqueos (GROUP_NUMBERS_LOCKED, SHIFT_DRAWN…) y "Generar cuadro".
 * Crea sus datos (prefijo "E2E Turnos") y los borra al terminar.
 */
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import { normalizeText } from './../src/common/utils/text.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import type { TournamentConfig } from './../src/tournaments/engine/config.types.js';

const config: TournamentConfig = {
  version: 1,
  rules: {
    distance: 20, inningsLimit: 30, allowDraws: true, points: { win: 2, draw: 1, loss: 0 },
    tiebreakers: ['POINTS', 'GENERAL_AVERAGE'], handicap: false,
  },
  phases: [
    { type: 'GRUPOS', name: 'Fase de grupos', groups: { mode: 'PLAYERS_PER_GROUP', value: 4 }, legs: 1, qualifiersPerGroup: 2, bestRanked: null },
    { type: 'ELIMINACION', name: 'Eliminación', entrants: 'AUTO', pairing: 'RANKED', thirdPlaceMatch: false },
  ],
};

const T14 = '2026-12-03T19:00:00.000Z'; // 2:00 p. m. en Bogotá
const T19 = '2026-12-04T00:00:00.000Z'; // 7:00 p. m.

describe('Turnos (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let token: string;
  let id: number;
  let late: number; // turno de las 7 p. m. (8 jugadores, 3 mesas)
  let early: number; // turno de las 2 p. m. (12 jugadores, 1 mesa)
  const playerIds: number[] = [];

  const http = () => request(app.getHttpServer());
  const auth = (req: request.Test) => req.set('Authorization', `Bearer ${token}`);
  const admin = () => auth(http().get(`/api/admin/tournaments/${id}`)).expect(200);
  const enroll = (playerId: number, shiftId?: number) => auth(http().post(`/api/tournaments/${id}/players`)).send({ playerId, shiftId });

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    const login = await http()
      .post('/api/auth/login')
      .send({ email: process.env.SUPER_ADMIN_EMAIL, password: process.env.SUPER_ADMIN_PASSWORD })
      .expect(200);
    token = login.body.accessToken;
    for (let i = 1; i <= 20; i++) {
      const name = `E2E Turnos Jugador ${i}`;
      const p = await prisma.player.create({ data: { name, nameNormalized: normalizeText(name), city: 'E2E', cityNormalized: 'e2e' } });
      playerIds.push(p.id);
    }
  });

  afterAll(async () => {
    await prisma.tournament.deleteMany({ where: { name: { startsWith: 'E2E Turnos' } } });
    await prisma.player.deleteMany({ where: { id: { in: playerIds } } });
    await app.close();
  });

  it('el primer turno recibe a los inscritos sin turno; luego el turno es obligatorio', async () => {
    const created = await auth(http().post('/api/tournaments'))
      .send({
        name: 'E2E Turnos Nacional',
        startDate: '2026-12-03',
        config,
        venues: [{ id: 'v1', name: 'Club E2E Turnos', tableCount: 3 }],
      })
      .expect(201);
    id = created.body.id;
    for (const p of playerIds.slice(0, 4)) await enroll(p).expect(201);

    // Mesas que no existen en la sede → 400
    const bad = await auth(http().post(`/api/admin/tournaments/${id}/shifts`)).send({ startsAt: T19, tables: [{ venueId: 'v1', tables: [4] }] }).expect(400);
    expect(bad.body.message).toContain('no tiene la mesa 4');

    const a = await auth(http().post(`/api/admin/tournaments/${id}/shifts`)).send({ startsAt: T19, tables: [{ venueId: 'v1', tables: [3, 1, 2] }] }).expect(201);
    late = a.body.shifts[0].id;
    expect(a.body.shifts[0]).toMatchObject({ playerCount: 4, tableCount: 3, groupsDrawnAt: null });
    expect(a.body.enrollments.every((e: { shiftId: number }) => e.shiftId === late)).toBe(true);
    expect(a.body.allowedActions).toMatchObject({ enroll: true, drawShift: false, moveGroupPlayers: false });

    const b = await auth(http().post(`/api/admin/tournaments/${id}/shifts`)).send({ startsAt: T14, tables: [{ venueId: 'v1', tables: [1] }] }).expect(201);
    early = b.body.shifts[0].id; // ordenados por hora: el de las 2 p. m. primero
    expect(b.body.shifts.map((s: { id: number }) => s.id)).toEqual([early, late]);

    expect((await enroll(playerIds[4]).expect(400)).body.code).toBe('SHIFT_REQUIRED');
    for (const p of playerIds.slice(4, 8)) await enroll(p, late).expect(201);
    for (const p of playerIds.slice(8, 20)) await enroll(p, early).expect(201);
  });

  it('sortea por turno con numeración global y avisa cuando no alcanzan las mesas', async () => {
    const noFixture = await auth(http().post(`/api/admin/tournaments/${id}/shifts/${late}/draw`)).send({}).expect(409);
    expect(noFixture.body.code).toBe('FIXTURE_REQUIRED');

    // "Iniciar": solo las fases
    const fx = await auth(http().post(`/api/tournaments/${id}/fixture`)).expect(200);
    expect(fx.body.phases.map((p: { groups: unknown[]; matches: unknown[] }) => [p.groups.length, p.matches.length])).toEqual([[0, 0], [0, 0]]);

    // El turno de la noche primero: como el de la tarde no tiene grupos, toma Grupo 1 y 2
    const d1 = await auth(http().post(`/api/admin/tournaments/${id}/shifts/${late}/draw`)).send({}).expect(200);
    expect(d1.body.tableWarning).toBeNull();
    expect(d1.body.phases[0].groups.map((g: { name: string }) => g.name)).toEqual(['Grupo 1', 'Grupo 2']);
    expect(d1.body.phases[0].matches.every((m: { scheduledAt: string; venueName: string }) => m.scheduledAt === T19 && m.venueName === 'Club E2E Turnos')).toBe(true);

    expect((await enroll(playerIds[0], late).expect(409)).body.code).toBe('ALREADY_ENROLLED');
    const drawnRow = await prisma.tournamentPlayer.findFirstOrThrow({ where: { tournamentId: id, playerId: playerIds[0] } });
    const moved = await auth(http().patch(`/api/tournaments/${id}/players/${drawnRow.id}`)).send({ shiftId: early }).expect(409);
    expect(moved.body.code).toBe('SHIFT_DRAWN');
    expect((await auth(http().post(`/api/admin/tournaments/${id}/knockout`)).expect(409)).body.code).toBe('SHIFTS_PENDING');

    // La tarde: 12 jugadores, 3 grupos y 1 mesa → Grupo 1-3 y la noche pasa a Grupo 4-5
    const d2 = await auth(http().post(`/api/admin/tournaments/${id}/shifts/${early}/draw`)).send({}).expect(200);
    expect(d2.body.tableWarning).toBe('3 grupos y 1 mesa: 2 grupos comparten mesa y juegan después del otro grupo de esa mesa.');
    const groups = d2.body.phases[0].groups;
    expect(groups.map((g: { name: string; shiftId: number }) => [g.name, g.shiftId])).toEqual([
      ['Grupo 1', early], ['Grupo 2', early], ['Grupo 3', early], ['Grupo 4', late], ['Grupo 5', late],
    ]);
    expect(groups.map((g: { table: { tableNumber: number; turn: number; after: string | null } }) => [g.table.tableNumber, g.table.turn, g.table.after])).toEqual([
      [1, 1, null], [1, 2, 'Grupo 1'], [1, 3, 'Grupo 2'], [1, 1, null], [2, 1, null],
    ]);
    const shifts = d2.body.shifts;
    expect(shifts[0]).toMatchObject({ id: early, groupCount: 3, groupRange: { first: 1, last: 3 }, tableWarning: expect.stringContaining('3 grupos y 1 mesa') });
    expect(shifts[1]).toMatchObject({ id: late, groupRange: { first: 4, last: 5 }, tableWarning: null });
    // P1… siguen el orden de los turnos: primero las partidas de la tarde
    const ordered = [...d2.body.phases[0].matches].sort((x: { order: number }, y: { order: number }) => x.order - y.order);
    expect(ordered[0].scheduledAt).toBe(T14);
    expect(ordered.at(-1).scheduledAt).toBe(T19);
  });

  it('un turno empezado no se vuelve a sortear ni cambia de números', async () => {
    const lateGroup = await prisma.group.findFirstOrThrow({ where: { shiftId: late, number: 4 } });
    const match = await prisma.match.findFirstOrThrow({ where: { groupId: lateGroup.id } });
    await prisma.match.update({ where: { id: match.id }, data: { status: 'EN_JUEGO', startedAt: new Date() } });

    const redraw = await auth(http().post(`/api/admin/tournaments/${id}/shifts/${late}/draw`)).send({}).expect(409);
    expect(redraw.body.code).toBe('SHIFT_STARTED');

    // Pasar la tarde a después de la noche correría el Grupo 4-5 (empezado) a 1-2 → rechazado
    const locked = await auth(http().patch(`/api/admin/tournaments/${id}/shifts/${early}`)).send({ startsAt: '2026-12-04T03:00:00.000Z' }).expect(409);
    expect(locked.body.code).toBe('GROUP_NUMBERS_LOCKED');
    expect(locked.body.message).toContain('jueves 3 de diciembre, 7:00 p. m.');
    expect((await admin()).body.shifts[0].startsAt).toBe(T14); // no cambió nada

    // Correr la noche una hora no renumera: se puede, y sus partidas pendientes toman la hora nueva
    const later = '2026-12-04T01:00:00.000Z';
    const ok = await auth(http().patch(`/api/admin/tournaments/${id}/shifts/${late}`)).send({ startsAt: later }).expect(200);
    const lateMatches = ok.body.phases[0].matches.filter((m: { groupId: number }) => ok.body.phases[0].groups.some((g: { id: number; shiftId: number }) => g.id === m.groupId && g.shiftId === late));
    expect(lateMatches.filter((m: { status: string }) => m.status === 'PENDIENTE').every((m: { scheduledAt: string }) => m.scheduledAt === later)).toBe(true);

    // Volver a sortear la tarde (no empezada) manteniendo los grupos: no toca la noche
    const again = await auth(http().post(`/api/admin/tournaments/${id}/shifts/${early}/draw`)).send({ keepGroupCount: true }).expect(200);
    expect(again.body.phases[0].groups.map((g: { name: string }) => g.name)).toEqual(['Grupo 1', 'Grupo 2', 'Grupo 3', 'Grupo 4', 'Grupo 5']);
    expect(await prisma.group.count({ where: { id: lateGroup.id, number: 4 } })).toBe(1);
    await prisma.match.update({ where: { id: match.id }, data: { status: 'PENDIENTE', startedAt: null } });
  });

  it('turnos con inscritos no se eliminan, mover jugadores solo dentro del turno y "Generar cuadro" ya se puede', async () => {
    const del = await auth(http().delete(`/api/admin/tournaments/${id}/shifts/${early}`)).expect(409);
    expect(del.body.code).toBe('SHIFT_HAS_PLAYERS');
    const extra = await auth(http().post(`/api/admin/tournaments/${id}/shifts`)).send({ startsAt: '2026-12-05T00:00:00.000Z', tables: [] }).expect(201);
    const extraId = extra.body.shifts.at(-1).id;
    await auth(http().delete(`/api/admin/tournaments/${id}/shifts/${extraId}`)).expect(200);

    // Mover / intercambiar: solo dentro del mismo turno y mientras el turno no empezó
    const memberOf = async (groupNumber: number, shiftId: number) =>
      (await prisma.group.findFirstOrThrow({ where: { shiftId, number: groupNumber }, include: { players: true } })).players[0].tournamentPlayerId;
    const g1 = await prisma.group.findFirstOrThrow({ where: { shiftId: early, number: 1 } });
    const g3 = await prisma.group.findFirstOrThrow({ where: { shiftId: early, number: 3 } });
    const untouched = (await prisma.match.findMany({ where: { groupId: g3.id }, select: { id: true } })).map((m) => m.id).sort((a, b) => a - b);
    const [inG1, inG2] = [await memberOf(1, early), await memberOf(2, early)];
    const swapped = await auth(http().post(`/api/tournaments/${id}/groups/swap`)).send({ enrollmentIdA: inG1, enrollmentIdB: inG2 }).expect(200);
    const swappedG1 = swapped.body.phases[0].groups.find((g: { id: number }) => g.id === g1.id);
    expect(swappedG1.players.map((p: { enrollmentId: number }) => p.enrollmentId)).toContain(inG2);
    // Solo se rehacen las partidas de los grupos que cambiaron, con la hora del turno y su mesa
    expect((await prisma.match.findMany({ where: { groupId: g3.id }, select: { id: true } })).map((m) => m.id).sort((a, b) => a - b)).toEqual(untouched);
    const g1Matches = await prisma.match.findMany({ where: { groupId: g1.id } });
    expect(g1Matches.every((m) => m.scheduledAt?.toISOString() === T14 && m.tableNumber === g1.tableNumber)).toBe(true);

    const cross = await auth(http().post(`/api/tournaments/${id}/groups/swap`)).send({ enrollmentIdA: inG1, enrollmentIdB: await memberOf(4, late) }).expect(400);
    expect(cross.body.message).toContain('mismo turno');

    const lateMatch = await prisma.match.findFirstOrThrow({ where: { group: { shiftId: late } } });
    await prisma.match.update({ where: { id: lateMatch.id }, data: { status: 'EN_JUEGO', startedAt: new Date() } });
    const started = await auth(http().post(`/api/tournaments/${id}/groups/swap`)).send({ enrollmentIdA: await memberOf(4, late), enrollmentIdB: await memberOf(5, late) }).expect(409);
    expect(started.body.code).toBe('SHIFT_STARTED');
    expect((await admin()).body.shifts.map((s: { started: boolean }) => s.started)).toEqual([false, true]);
    await prisma.match.update({ where: { id: lateMatch.id }, data: { status: 'PENDIENTE', startedAt: null } });

    const ko = await auth(http().post(`/api/admin/tournaments/${id}/knockout`)).expect(200);
    expect(ko.body.autoBracket).toMatchObject({ qualifiers: 10, entrants: 10, upToDate: true });

    // Lo público también trae los turnos y la mesa de cada grupo
    await auth(http().patch(`/api/tournaments/${id}/status`)).send({ status: 'PROGRAMADO' }).expect(200);
    const pub = await http().get(`/api/tournaments/${id}`).expect(200);
    expect(pub.body.shifts).toHaveLength(2);
    expect(pub.body.phases[0].groups[0].table).toMatchObject({ venueName: 'Club E2E Turnos', tableNumber: 1 });
    expect(JSON.stringify(pub.body)).not.toContain('enrollments');
  });
});
