/**
 * e2e del check-in (bloque C1): presentes / ausentes / sin confirmar por turno, el sorteo sin ausentes,
 * W.O. automáticos "No se presentó" al marcar ausente después del sorteo (y su vuelta atrás), cierre y
 * reapertura del check-in, bloqueo de quien ya jugó, posición "No se presentó" y auditoría.
 * Crea sus datos (prefijo "E2E Check-in") y los borra al terminar.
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

const T14 = '2026-12-10T19:00:00.000Z';

interface EnrollmentView {
  id: number;
  checkInStatus: string;
  hasPlayed: boolean;
  player: { id: number; name: string };
}
interface MatchView {
  id: number;
  groupId: number | null;
  status: string;
  a: { player: { id: number } | null; absent: boolean };
  b: { player: { id: number } | null; absent: boolean };
  result: { outcome: string | null; outcomeNote: string | null; isAutomatic: boolean; winnerId: number | null };
}

describe('Check-in (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let token: string;
  let id: number;
  let shiftId: number;
  const playerIds: number[] = [];

  const http = () => request(app.getHttpServer());
  const auth = (req: request.Test) => req.set('Authorization', `Bearer ${token}`);
  const admin = async () => (await auth(http().get(`/api/admin/tournaments/${id}`)).expect(200)).body;
  const enrollmentOf = (body: { enrollments: EnrollmentView[] }, playerId: number) => body.enrollments.find((e) => e.player.id === playerId)!;
  const checkIn = (enrollmentId: number, status: string) => auth(http().put(`/api/admin/tournaments/${id}/check-in/${enrollmentId}`)).send({ status });
  const groupMatchesOf = (body: { phases: { matches: MatchView[] }[] }, playerId: number) =>
    body.phases[0].matches.filter((m) => m.a.player?.id === playerId || m.b.player?.id === playerId);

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
    for (let i = 1; i <= 10; i++) {
      const name = `E2E Check-in Jugador ${String(i).padStart(2, '0')}`;
      const p = await prisma.player.create({ data: { name, nameNormalized: normalizeText(name), city: 'E2E', cityNormalized: 'e2e' } });
      playerIds.push(p.id);
    }
  });

  afterAll(async () => {
    await prisma.tournament.deleteMany({ where: { name: { startsWith: 'E2E Check-in' } } });
    await prisma.player.deleteMany({ where: { id: { in: playerIds } } });
    await app.close();
  });

  it('en BORRADOR no hay check-in; en PROGRAMADO cuenta presentes, ausentes y sin confirmar por turno', async () => {
    const created = await auth(http().post('/api/tournaments'))
      .send({ name: 'E2E Check-in Abierto', startDate: '2026-12-10', config, venues: [{ id: 'v1', name: 'Club E2E Check-in', tableCount: 4 }] })
      .expect(201);
    id = created.body.id;
    const s = await auth(http().post(`/api/admin/tournaments/${id}/shifts`)).send({ startsAt: T14, tables: [{ venueId: 'v1', tables: [1, 2, 3] }] }).expect(201);
    shiftId = s.body.shifts[0].id;
    for (const p of playerIds) await auth(http().post(`/api/tournaments/${id}/players`)).send({ playerId: p, shiftId }).expect(201);

    let body = await admin();
    expect(body.enrollments.every((e: EnrollmentView) => e.checkInStatus === 'PENDIENTE')).toBe(true);
    expect(body.allowedActions.checkIn).toBe(false);
    expect((await checkIn(enrollmentOf(body, playerIds[0]).id, 'PRESENTE').expect(409)).body.code).toBe('INVALID_STATE');

    await auth(http().post(`/api/tournaments/${id}/fixture`)).expect(200);
    await auth(http().patch(`/api/tournaments/${id}/status`)).send({ status: 'PROGRAMADO' }).expect(200);
    body = await admin();
    expect(body.allowedActions.checkIn).toBe(true);

    // 7 presentes, 1 ausente antes del sorteo y 2 sin confirmar
    for (const p of playerIds.slice(0, 7)) await checkIn(enrollmentOf(body, p).id, 'PRESENTE').expect(200);
    const absentBefore = await checkIn(enrollmentOf(body, playerIds[7]).id, 'AUSENTE').expect(200);
    expect(absentBefore.body.changedMatches).toBe(0); // sin grupos todavía: no hay W.O.
    expect(absentBefore.body.shifts[0].checkIn).toEqual({ present: 7, absent: 1, pending: 2 });
    expect(enrollmentOf(absentBefore.body, playerIds[0])).toMatchObject({ checkInStatus: 'PRESENTE', checkedInAt: expect.any(String) });

    expect((await checkIn(enrollmentOf(body, playerIds[0]).id, 'TARDE').expect(400)).body.details.join(' ')).toContain('PRESENTE, AUSENTE o PENDIENTE');
  });

  it('el sorteo deja fuera a los ausentes y entra quien está sin confirmar', async () => {
    const drawn = await auth(http().post(`/api/admin/tournaments/${id}/shifts/${shiftId}/draw`)).send({}).expect(200);
    const members = drawn.body.phases[0].groups.flatMap((g: { players: { player: { id: number } }[] }) => g.players.map((p) => p.player.id));
    expect(members).toHaveLength(9);
    expect(members).not.toContain(playerIds[7]);
    expect(members).toEqual(expect.arrayContaining([playerIds[8], playerIds[9]]));
    // Ausente antes del sorteo: no tiene grupo, pero su posición final es "No se presentó"
    const row = await prisma.tournamentPlayer.findFirstOrThrow({ where: { tournamentId: id, playerId: playerIds[7] } });
    expect(row.placement).toMatchObject({ kind: 'NO_SE_PRESENTO', label: 'No se presentó' });
  });

  it('cerrar el check-in: los sin confirmar quedan ausentes y sus rivales ganan por W.O. "No se presentó"', async () => {
    const preview = await auth(http().get(`/api/admin/tournaments/${id}/check-in/close-preview`)).query({ shiftId }).expect(200);
    expect(preview.body.players.map((p: { name: string }) => p.name)).toEqual(['E2E Check-in Jugador 09', 'E2E Check-in Jugador 10']);
    const before = await admin();
    const expected = new Set([...groupMatchesOf(before, playerIds[8]), ...groupMatchesOf(before, playerIds[9])].map((m) => m.id));
    expect(new Set(preview.body.walkovers.map((w: { matchId: number }) => w.matchId))).toEqual(expected);
    expect(preview.body.walkovers[0].description).toMatch(/^Gana .+ por W\.O\.$|^Ninguno de los dos se presentó$/);

    expect((await auth(http().post(`/api/admin/tournaments/${id}/check-in/close`)).send({}).expect(400)).body.code).toBe('SHIFT_REQUIRED');
    const closed = await auth(http().post(`/api/admin/tournaments/${id}/check-in/close`)).send({ shiftId }).expect(200);
    expect(closed.body.shifts[0]).toMatchObject({ checkIn: { present: 7, absent: 3, pending: 0 }, checkInClosedAt: expect.any(String) });
    for (const m of groupMatchesOf(closed.body, playerIds[8])) {
      expect(m.result).toMatchObject({ outcome: 'WO', isAutomatic: true });
      expect(m.result.outcomeNote).toContain('Jugador 09 no se presentó');
      expect(m.result.winnerId).not.toBe(playerIds[8]);
      expect([m.a, m.b].find((side) => side.player?.id === playerIds[8])!.absent).toBe(true);
    }
    // En la tabla: al final, no clasifica y la observación lo dice
    const group = closed.body.phases[0].groups.find((g: { players: { player: { id: number } }[] }) => g.players.some((p) => p.player.id === playerIds[8]));
    const standing = group.standings.find((r: { playerId: number }) => r.playerId === playerIds[8]);
    expect(standing).toMatchObject({ eligible: false, absent: true, withdrawn: false, observation: 'No se presentó', points: 0 });
    // Un W.O. automático no es una partida jugada: el rival no queda "ya jugó" y nada se bloquea por eso
    expect(closed.body.matchCounts.playedMatches).toBe(0);
    const rival = groupMatchesOf(closed.body, playerIds[8]).map((m) => [m.a, m.b].find((x) => x.player?.id !== playerIds[8])!.player!.id)[0];
    expect(enrollmentOf(closed.body, rival)).toMatchObject({ hasPlayed: false });

    // El detalle público también lo muestra (y nunca trae quién hizo el check-in)
    const pub = await http().get(`/api/tournaments/${id}`).expect(200);
    expect(JSON.stringify(pub.body)).not.toContain('checkedInById');
    expect(pub.body.phases[0].groups.flatMap((g: { standings: { playerId: number; absent: boolean }[] }) => g.standings).find((r: { playerId: number }) => r.playerId === playerIds[8]).absent).toBe(true);
  });

  it('si llega después: vuelve a Presente y sus partidas quedan por jugar', async () => {
    const body = await admin();
    const e = enrollmentOf(body, playerIds[8]);
    const preview = await auth(http().get(`/api/admin/tournaments/${id}/check-in/${e.id}/preview`)).query({ status: 'PRESENTE' }).expect(200);
    const mine = groupMatchesOf(body, playerIds[8]);
    // Las que jugaba contra el otro ausente siguen en W.O.
    const vsOther = mine.filter((m) => [m.a.player?.id, m.b.player?.id].includes(playerIds[9]));
    expect(preview.body.restored).toHaveLength(mine.length - vsOther.length);
    expect(preview.body.walkovers).toHaveLength(vsOther.length);

    const back = await checkIn(e.id, 'PRESENTE').expect(200);
    for (const m of groupMatchesOf(back.body, playerIds[8])) {
      if (vsOther.some((x) => x.id === m.id)) expect(m.result).toMatchObject({ outcome: 'WO', isAutomatic: true, winnerId: playerIds[8] });
      else expect(m).toMatchObject({ status: 'PENDIENTE', result: { outcome: null, isAutomatic: false } });
    }
    const row = await prisma.tournamentPlayer.findFirstOrThrow({ where: { tournamentId: id, playerId: playerIds[8] } });
    expect(row.placement).toMatchObject({ kind: 'EN_COMPETENCIA' });
  });

  it('quien ya jugó no se marca ausente; un retirado no hace check-in; reabrir; auditoría', async () => {
    await auth(http().patch(`/api/tournaments/${id}/status`)).send({ status: 'EN_CURSO' }).expect(200);
    let body = await admin();
    const m = groupMatchesOf(body, playerIds[0]).find((x) => x.status === 'PENDIENTE')!;
    await auth(http().patch(`/api/admin/matches/${m.id}/status`)).send({ status: 'EN_JUEGO' }).expect(200);
    const locked = await checkIn(enrollmentOf(body, playerIds[0]).id, 'AUSENTE').expect(409);
    expect(locked.body.code).toBe('CHECK_IN_LOCKED');
    expect(locked.body.message).toContain('Retirar del torneo');

    const retired = enrollmentOf(body, playerIds[1]);
    await auth(http().post(`/api/admin/tournaments/${id}/players/${retired.id}/retire`)).send({ reason: 'Viaje' }).expect(200);
    expect((await checkIn(retired.id, 'AUSENTE').expect(409)).body.code).toBe('ALREADY_WITHDRAWN');

    const reopened = await auth(http().post(`/api/admin/tournaments/${id}/shifts/${shiftId}/check-in/reopen`)).expect(200);
    expect(reopened.body.shifts[0].checkInClosedAt).toBeNull();
    // Reabrir no cambia a los ausentes
    body = reopened.body;
    expect(enrollmentOf(body, playerIds[9]).checkInStatus).toBe('AUSENTE');

    const logs = await prisma.enrollmentLog.findMany({ where: { tournamentId: id }, orderBy: { id: 'asc' } });
    const count = (action: string) => logs.filter((l) => l.action === action).length;
    expect(count('CHECK_IN')).toBe(9); // 7 presentes + 1 ausente + el que volvió
    expect(count('CIERRE_CHECK_IN')).toBe(2);
    expect(count('REAPERTURA_CHECK_IN')).toBe(1);
    expect(logs.find((l) => l.action === 'CIERRE_CHECK_IN')).toMatchObject({
      playerName: 'E2E Check-in Jugador 09',
      before: { checkInStatus: 'PENDIENTE' },
      after: { checkInStatus: 'AUSENTE' },
      userId: expect.any(Number),
    });
  });

  it('sin turnos: el cierre es del torneo entero', async () => {
    const created = await auth(http().post('/api/tournaments')).send({ name: 'E2E Check-in Sin turnos', startDate: '2026-12-10', config }).expect(201);
    const tid = created.body.id;
    for (const p of playerIds.slice(0, 8)) await auth(http().post(`/api/tournaments/${tid}/players`)).send({ playerId: p }).expect(201);
    await auth(http().post(`/api/tournaments/${tid}/fixture`)).expect(200);
    await auth(http().patch(`/api/tournaments/${tid}/status`)).send({ status: 'PROGRAMADO' }).expect(200);
    expect((await auth(http().post(`/api/admin/tournaments/${tid}/check-in/close`)).send({ shiftId }).expect(400)).body.message).toBe('Este torneo no tiene turnos.');
    const closed = await auth(http().post(`/api/admin/tournaments/${tid}/check-in/close`)).send({}).expect(200);
    expect(closed.body.enrollments.every((e: EnrollmentView) => e.checkInStatus === 'AUSENTE')).toBe(true);
    // Todos ausentes: todas las partidas de grupos son W.O. sin ganador
    expect(closed.body.phases[0].matches.every((m: MatchView) => m.result.outcome === 'WO' && m.result.winnerId === null)).toBe(true);
    // Solo hay resultados automáticos: se puede volver a borrador
    await auth(http().patch(`/api/tournaments/${tid}/status`)).send({ status: 'BORRADOR' }).expect(200);
  });
});
