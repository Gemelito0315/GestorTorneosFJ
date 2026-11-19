/**
 * e2e de sedes y cuadro RANKED contra la base real:
 *  - validación de sedes (nombres únicos, mesas válidas, máximo de sedes);
 *  - "mesa ocupada" compara SEDE + mesa; la sede y la mesa deben existir en el torneo;
 *  - cuadro RANKED desde grupos: bloqueado hasta que termina la fase de grupos, y después
 *    Clasificado nº1 vs nº4 con los 1º de grupo arriba en la siembra.
 * Crea sus datos (prefijo "E2E Sedes") y los borra al terminar.
 */
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import { normalizeText } from './../src/common/utils/text.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import type { TournamentConfig } from './../src/tournaments/engine/config.types.js';
import { DEFAULT_RULES } from './../src/tournaments/engine/templates.js';

interface Side { player: { id: number } | null; rank: number | null }
interface MatchJson { id: number; order: number; round: number; groupId: number | null; status: string; a: Side; b: Side }

describe('Sedes y cuadro RANKED (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let token: string;
  let tournamentId: number;
  const playerIds: number[] = [];

  const http = () => request(app.getHttpServer());
  const auth = (req: request.Test) => req.set('Authorization', `Bearer ${token}`);

  const venues = [
    { id: 'norte', name: 'Club Norte', tableCount: 2 },
    { id: 'sur', name: 'Club Sur', tableCount: 2 },
  ];
  const config: TournamentConfig = {
    version: 1,
    rules: { ...structuredClone(DEFAULT_RULES), distance: 20, inningsLimit: 40, tiebreakers: ['POINTS', 'GENERAL_AVERAGE'] },
    phases: [
      { type: 'GRUPOS', name: 'Grupos', groups: { mode: 'GROUP_COUNT', value: 2 }, legs: 1, qualifiersPerGroup: 2, bestRanked: null },
      { type: 'ELIMINACION', name: 'Final', entrants: 4, pairing: 'RANKED', thirdPlaceMatch: false },
    ],
  };

  const detail = async () => (await auth(http().get(`/api/admin/tournaments/${tournamentId}`)).expect(200)).body;
  const matches = async (): Promise<MatchJson[]> => (await detail()).phases.flatMap((p: { matches: MatchJson[] }) => p.matches);
  const schedule = (m: MatchJson, body: object) => auth(http().patch(`/api/admin/matches/${m.id}/schedule`)).send(body);
  const setStatus = (m: MatchJson, status: string) => auth(http().patch(`/api/admin/matches/${m.id}/status`)).send({ status });
  /** Gana el de menor id 20 a 10; las entradas cambian por partida para que no haya empates entre grupos. */
  const playLowerWins = (m: MatchJson, innings: number) => {
    const aWins = m.a.player!.id < m.b.player!.id;
    const run = (c: number) => Math.min(c, Math.ceil(c / innings) + 1);
    return auth(http().put(`/api/admin/matches/${m.id}/result`))
      .send({
        breakSide: aWins ? 'B' : 'A', // gana la amarilla: los dos juegan las mismas entradas
        caromsA: aWins ? 20 : 10, caromsB: aWins ? 10 : 20, inningsA: innings, inningsB: innings,
        highRunA: run(aWins ? 20 : 10), highRunB: run(aWins ? 10 : 20), highRunInningA: 1, highRunInningB: 1,
      })
      .expect(200);
  };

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

    await prisma.tournament.deleteMany({ where: { name: { startsWith: 'E2E Sedes' } } });
    await prisma.player.deleteMany({ where: { name: { startsWith: 'E2E Sedes Jugador' } } });
    for (let i = 1; i <= 6; i++) {
      const name = `E2E Sedes Jugador ${i}`;
      const p = await prisma.player.create({ data: { name, nameNormalized: normalizeText(name), city: 'E2E', cityNormalized: 'e2e' } });
      playerIds.push(p.id);
    }
  });

  afterAll(async () => {
    await prisma.tournament.deleteMany({ where: { name: { startsWith: 'E2E Sedes' } } });
    await prisma.player.deleteMany({ where: { id: { in: playerIds } } });
    await app.close();
  });

  it('valida las sedes: nombres únicos, mesas válidas y máximo 20', async () => {
    const base = { name: 'E2E Sedes Inválido', startDate: '2026-12-01', config };
    const dup = await auth(http().post('/api/tournaments')).send({ ...base, venues: [venues[0], { ...venues[1], name: 'club norte' }] }).expect(400);
    expect(dup.body.message).toContain('repetida');
    await auth(http().post('/api/tournaments')).send({ ...base, venues: [{ ...venues[0], tables: ['x'] }] }).expect(400);
    await auth(http().post('/api/tournaments')).send({ ...base, venues: [{ ...venues[0], tableCount: 0 }] }).expect(400);
    const many = Array.from({ length: 21 }, (_, i) => ({ id: `s${i}`, name: `Sede ${i}`, tableCount: 1 }));
    await auth(http().post('/api/tournaments')).send({ ...base, venues: many }).expect(400);
  });

  it('crea el torneo con dos sedes (públicas en el detalle)', async () => {
    const created = await auth(http().post('/api/tournaments'))
      .send({ name: 'E2E Sedes Copa', startDate: '2026-12-01', config, venues })
      .expect(201);
    tournamentId = created.body.id;
    for (const [i, playerId] of playerIds.entries()) {
      await auth(http().post(`/api/tournaments/${tournamentId}/players`)).send({ playerId, seed: i + 1 }).expect(201);
    }
    await auth(http().post(`/api/tournaments/${tournamentId}/fixture`)).expect(200);
    for (const status of ['PROGRAMADO', 'EN_CURSO']) {
      await auth(http().patch(`/api/tournaments/${tournamentId}/status`)).send({ status }).expect(200);
    }
    const pub = (await http().get(`/api/tournaments/${tournamentId}`).expect(200)).body;
    expect(pub.venues.map((v: { name: string }) => v.name)).toEqual(['Club Norte', 'Club Sur']);
  });

  it('la sede y la mesa deben existir en el torneo', async () => {
    const [m] = (await matches()).filter((x) => x.groupId !== null);
    const unknown = await schedule(m, { venueName: 'Club Inexistente', tableNumber: 1 }).expect(400);
    expect(unknown.body.message).toContain('no está entre las sedes');
    const table = await schedule(m, { venueName: 'Club Norte', tableNumber: 3 }).expect(400);
    expect(table.body.message).toContain('2 mesas');
  });

  it('mesa ocupada = misma sede y misma mesa (la mesa 1 de otra sede está libre)', async () => {
    // Partidas de grupos distintos: no comparten jugadores, así que solo puede chocar la mesa
    const groupIds = [...new Set((await matches()).filter((x) => x.groupId !== null).map((x) => x.groupId))];
    const [a1] = (await matches()).filter((x) => x.groupId === groupIds[0]);
    const [b1] = (await matches()).filter((x) => x.groupId === groupIds[1]);
    await schedule(a1, { venueName: 'Club Norte', tableNumber: 1 }).expect(200);
    await schedule(b1, { venueName: 'Club Sur', tableNumber: 1 }).expect(200);
    await setStatus(a1, 'EN_JUEGO').expect(200);
    await setStatus(b1, 'EN_JUEGO').expect(200); // misma mesa 1, otra sede: libre

    await setStatus(b1, 'PENDIENTE').expect(200);
    await schedule(b1, { venueName: 'Club Norte', tableNumber: 1 }).expect(200);
    const busy = await setStatus(b1, 'EN_JUEGO').expect(409);
    expect(busy.body.code).toBe('TABLE_BUSY');
    expect(busy.body.message).toContain('mesa 1 de Club Norte');
    await setStatus(a1, 'PENDIENTE').expect(200);
  });

  it('cuadro RANKED bloqueado mientras no terminan los grupos', async () => {
    const ko = (await matches()).filter((x) => x.groupId === null && x.round === 1);
    expect(ko).toHaveLength(2);
    expect(ko.every((m) => m.a.player === null && m.b.player === null)).toBe(true);
    expect(ko.map((m) => [m.a.rank, m.b.rank])).toEqual([[1, 4], [2, 3]]);
    const blocked = await setStatus(ko[0], 'EN_JUEGO').expect(409);
    expect(blocked.body.code).toBe('MATCH_NOT_READY');
  });

  it('al terminar los grupos: nº1 vs nº4, los 1º de grupo arriba en la siembra, y se puede jugar', async () => {
    const group = (await matches()).filter((x) => x.groupId !== null);
    for (const [i, m] of group.entries()) await playLowerWins(m, 20 + i * 3);

    const d = await detail();
    const groupPhase = d.phases.find((p: { type: string }) => p.type === 'GRUPOS');
    const firsts = groupPhase.groups.map((g: { standings: { playerId: number }[] }) => g.standings[0].playerId);
    const ko = d.phases.find((p: { type: string }) => p.type === 'ELIMINACION').matches
      .filter((m: MatchJson) => m.round === 1)
      .sort((x: MatchJson, y: MatchJson) => x.order - y.order);
    // Clasificados nº1 y nº2 son los dos 1º de grupo
    const seedOne = ko[0].a.player.id;
    const seedTwo = ko[1].a.player.id;
    expect([...firsts].sort((x: number, y: number) => x - y)).toEqual([seedOne, seedTwo].sort((x, y) => x - y));
    // La tabla general muestra la siembra porque el cuadro es RANKED
    expect(groupPhase.overallStandings.find((r: { playerId: number }) => r.playerId === seedOne).seed).toBe(1);
    await auth(http().patch(`/api/admin/matches/${ko[0].id}/status`)).send({ status: 'EN_JUEGO' }).expect(200);
  });
});
