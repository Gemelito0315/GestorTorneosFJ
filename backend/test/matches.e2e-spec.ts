/**
 * e2e de partidas y resultados contra la base real: programación, en juego, carga, avance del
 * cuadro, corrección bloqueada, anulación, W.O., retiros, tablas de posiciones y permisos.
 * Crea sus datos (prefijo "E2E Partidas") y los borra al terminar.
 */
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import { normalizeText } from './../src/common/utils/text.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import type { TournamentConfig } from './../src/tournaments/engine/config.types.js';
import { DEFAULT_RULES } from './../src/tournaments/engine/templates.js';

interface Side { player: { id: number; name: string } | null }
interface MatchJson {
  id: number;
  order: number;
  round: number;
  groupId: number | null;
  status: string;
  updatedAt: string;
  a: Side;
  b: Side;
  result: { winnerId: number | null; outcome: string | null; isAutomatic: boolean };
}

describe('Partidas y resultados (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let token: string;
  let playerToken: string;
  let tournamentId: number;
  const playerIds: number[] = [];
  const PLAYER_EMAIL = 'e2e-partidas-jugador@example.com';
  const PLAYER_PASSWORD = 'Jugador-E2E-2026!';

  const http = () => request(app.getHttpServer());
  const auth = (req: request.Test, t = token) => req.set('Authorization', `Bearer ${t}`);

  // 6 jugadores: 2 grupos de 3, clasifican 2 por grupo → semifinales 1A-2B / 1B-2A → final
  const config: TournamentConfig = {
    version: 1,
    rules: { ...structuredClone(DEFAULT_RULES), distance: 20, inningsLimit: 40 },
    phases: [
      { type: 'GRUPOS', name: 'Grupos', groups: { mode: 'GROUP_COUNT', value: 2 }, legs: 1, qualifiersPerGroup: 2, bestRanked: null },
      { type: 'ELIMINACION', name: 'Final', entrants: 4, pairing: 'GROUP_CROSS', thirdPlaceMatch: false },
    ],
  };

  const detail = async () => (await auth(http().get(`/api/admin/tournaments/${tournamentId}`)).expect(200)).body;
  const allMatches = async (): Promise<MatchJson[]> => (await detail()).phases.flatMap((p: { matches: MatchJson[] }) => p.matches);
  const groupMatches = async () => (await allMatches()).filter((m) => m.groupId !== null);
  const knockout = async () => (await allMatches()).filter((m) => m.groupId === null);

  /** Resultado válido en cualquier fase: gana `side` 20 a 12 en 30 entradas, saliendo con la amarilla. */
  const win = (side: 'A' | 'B') => ({
    breakSide: side === 'A' ? 'B' : 'A',
    caromsA: side === 'A' ? 20 : 12,
    caromsB: side === 'B' ? 20 : 12,
    inningsA: 30,
    inningsB: 30,
    highRunA: 4,
    highRunB: 3,
    highRunInningA: 10,
    highRunInningB: 21,
  });
  /** Gana el de menor id. */
  const lowerWins = (m: MatchJson) => (m.a.player!.id < m.b.player!.id ? 'A' : 'B');
  const put = (m: MatchJson, body: object, t = token) => auth(http().put(`/api/admin/matches/${m.id}/result`), t).send(body);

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

    for (let i = 1; i <= 6; i++) {
      const name = `E2E Partidas Jugador ${i}`;
      const p = await prisma.player.create({ data: { name, nameNormalized: normalizeText(name), city: 'E2E', cityNormalized: 'e2e' } });
      playerIds.push(p.id);
    }
    await prisma.user.deleteMany({ where: { email: PLAYER_EMAIL } });
    await prisma.user.create({
      data: { email: PLAYER_EMAIL, passwordHash: await bcrypt.hash(PLAYER_PASSWORD, 10), role: 'PLAYER', playerId: playerIds[0] },
    });
    const playerLogin = await http().post('/api/auth/login').send({ email: PLAYER_EMAIL, password: PLAYER_PASSWORD }).expect(200);
    playerToken = playerLogin.body.accessToken;

    const created = await auth(http().post('/api/tournaments'))
      .send({ name: 'E2E Partidas Copa', startDate: '2026-12-01', config })
      .expect(201);
    tournamentId = created.body.id;
    for (const [i, playerId] of playerIds.entries()) {
      await auth(http().post(`/api/tournaments/${tournamentId}/players`)).send({ playerId, seed: i + 1 }).expect(201);
    }
    await auth(http().post(`/api/tournaments/${tournamentId}/fixture`)).expect(200);
    await auth(http().patch(`/api/tournaments/${tournamentId}/status`)).send({ status: 'PROGRAMADO' }).expect(200);
  });

  afterAll(async () => {
    await prisma.tournament.deleteMany({ where: { name: { startsWith: 'E2E Partidas' } } });
    await prisma.user.deleteMany({ where: { email: PLAYER_EMAIL } });
    await prisma.player.deleteMany({ where: { id: { in: playerIds } } });
    await app.close();
  });

  it('permisos: anónimo 401, PLAYER 403', async () => {
    const [m] = await groupMatches();
    await http().put(`/api/admin/matches/${m.id}/result`).send(win('A')).expect(401);
    await put(m, win('A'), playerToken).expect(403);
    await auth(http().get(`/api/admin/matches/${m.id}`), playerToken).expect(403);
  });

  it('programar se permite en PROGRAMADO; cargar resultados solo EN_CURSO', async () => {
    const [m1, m2] = await groupMatches();
    const scheduled = await auth(http().patch(`/api/admin/matches/${m1.id}/schedule`))
      .send({ scheduledAt: '2026-12-01T19:00:00-05:00', tableNumber: 2 })
      .expect(200);
    expect(scheduled.body.match.tableNumber).toBe(2);
    await auth(http().patch(`/api/admin/matches/${m2.id}/schedule`)).send({ tableNumber: 2 }).expect(200);

    const early = await put(m1, win('A')).expect(409);
    expect(early.body.code).toBe('INVALID_STATE');
    await auth(http().patch(`/api/tournaments/${tournamentId}/status`)).send({ status: 'EN_CURSO' }).expect(200);
  });

  it('en juego: no dos partidas en la misma mesa', async () => {
    const [m1, m2] = await groupMatches();
    const live = await auth(http().patch(`/api/admin/matches/${m1.id}/status`)).send({ status: 'EN_JUEGO' }).expect(200);
    expect(live.body.match.status).toBe('EN_JUEGO');
    const busy = await auth(http().patch(`/api/admin/matches/${m2.id}/status`)).send({ status: 'EN_JUEGO' }).expect(409);
    expect(busy.body.code).toBe('TABLE_BUSY');
  });

  it('valida el resultado según las reglas de la fase', async () => {
    const [m] = await groupMatches();
    const bad = await put(m, { ...win('A'), caromsA: 21 }).expect(400);
    expect(bad.body.code).toBe('INVALID_RESULT');
    expect(bad.body.details[0]).toContain('caromsA');
    const unfinished = await put(m, { ...win('A'), caromsA: 15 }).expect(400);
    expect(unfinished.body.message).toContain('aún no termina');
  });

  it('cargar todos los grupos completa las semifinales y llena las tablas', async () => {
    for (const m of await groupMatches()) await put(m, win(lowerWins(m))).expect(200);
    const d = await detail();
    for (const g of d.phases[0].groups) {
      expect(g.complete).toBe(true);
      expect(g.standings.map((r: { position: number }) => r.position)).toEqual([1, 2, 3]);
      expect(g.standings.slice(0, 2).every((r: { qualification: string; qualificationConfirmed: boolean }) => r.qualification === 'DIRECTO' && r.qualificationConfirmed)).toBe(true);
    }
    const semis = (await knockout()).filter((m) => m.round === 1);
    expect(semis.every((m) => m.a.player && m.b.player)).toBe(true);

    // Lo público también trae las tablas, sin datos de cuentas
    const pub = await http().get(`/api/tournaments/${tournamentId}`).expect(200);
    expect(pub.body.phases[0].groups[0].standings).toHaveLength(3);
    expect(JSON.stringify(pub.body)).not.toContain('@');
  });

  it('blanca y contrasalida: en grupos la amarilla iguala; en eliminación termina con una entrada menos', async () => {
    const [g] = await groupMatches();
    const groupInfo = await auth(http().get(`/api/admin/matches/${g.id}`)).expect(200);
    expect(groupInfo.body.rules.equalizingInning).toBe(true);
    // Se guardan las entradas y la entrada de la mayor serie de cada jugador, y quién salió con la blanca
    expect(groupInfo.body.match.result).toMatchObject({ inningsA: 30, inningsB: 30, highRunInningA: 10, highRunInningB: 21 });
    expect(['A', 'B']).toContain(groupInfo.body.match.result.breakSide);
    // Con contrasalida, si gana la blanca la amarilla juega las mismas entradas
    const bad = await put(g, { ...win('A'), breakSide: 'A', inningsB: 29 }).expect(400);
    expect(bad.body.details[0]).toContain('inningsB');

    const [semi] = (await knockout()).filter((m) => m.round === 1);
    const koInfo = await auth(http().get(`/api/admin/matches/${semi.id}`)).expect(200);
    expect(koInfo.body.rules.equalizingInning).toBe(false);
    // Sin contrasalida, si gana la blanca la amarilla no puede tener las mismas entradas
    const same = await put(semi, { ...win('A'), breakSide: 'A' }).expect(400);
    expect(same.body.details[0]).toContain('inningsB');
    // Quién salió con la blanca es obligatorio
    const missing = await put(semi, { ...win('A'), breakSide: undefined }).expect(400);
    expect(missing.body.code).toBe('VALIDATION_ERROR');
  });

  it('corrección: bloqueada si cambia una partida ya jugada; anulando hacia atrás se puede', async () => {
    const [semi] = (await knockout()).filter((m) => m.round === 1);
    await put(semi, win(lowerWins(semi))).expect(200);

    // El 1º del grupo A pierde con el 2º → cambia el 1º del grupo, que ya jugó la semifinal
    const groupA = (await detail()).phases[0].groups[0];
    const [first, second] = groupA.standings.map((r: { playerId: number }) => r.playerId);
    const direct = (await groupMatches()).find(
      (m) => [m.a.player!.id, m.b.player!.id].includes(first) && [m.a.player!.id, m.b.player!.id].includes(second),
    )!;
    const loserFirst = direct.a.player!.id === second ? 'A' : 'B';
    const locked = await put(direct, win(loserFirst)).expect(409);
    expect(locked.body.code).toBe('RESULT_LOCKED');
    expect(locked.body.message).toContain('Anula primero');

    // Anular la semifinal y luego corregir
    await auth(http().delete(`/api/admin/matches/${semi.id}/result`)).send({ note: 'Se corrige el grupo A' }).expect(200);
    await put(direct, win(loserFirst)).expect(200);
    const after = (await detail()).phases[0].groups[0].standings[0].playerId;
    expect(after).toBe(second);

    const info = await auth(http().get(`/api/admin/matches/${direct.id}`)).expect(200);
    expect(info.body.logs.map((l: { action: string }) => l.action)).toEqual(['CORRECCION', 'CARGA']);
    expect(info.body.logs[0].user.email).toBe(process.env.SUPER_ADMIN_EMAIL);
  });

  it('edición simultánea: un updatedAt viejo se rechaza (409 STALE_MATCH)', async () => {
    const [m] = await groupMatches();
    const stale = await put(m, { ...win(lowerWins(m)), expectedUpdatedAt: '2020-01-01T00:00:00.000Z' }).expect(409);
    expect(stale.body.code).toBe('STALE_MATCH');
  });

  it('retiro ANTES de la eliminación: la vista previa muestra que entra el siguiente del grupo', async () => {
    const semis = (await knockout()).filter((m) => m.round === 1);
    expect(semis.every((m) => m.status === 'PENDIENTE')).toBe(true); // la semifinal jugada se anuló
    const qualifiedId = semis[0].a.player!.id;
    const enrollment = (await detail()).enrollments.find((e: { player: { id: number } }) => e.player.id === qualifiedId);
    const preview = await auth(http().get(`/api/admin/tournaments/${tournamentId}/players/${enrollment.id}/retire-preview`)).expect(200);
    expect(preview.body.affected).toEqual([]);
    expect(preview.body.replacements[0].description).toContain('en lugar de');
  });

  it('retiro con la eliminación empezada: el rival gana la semifinal por RETIRO', async () => {
    const [played, semi] = (await knockout()).filter((m) => m.round === 1);
    await put(played, win(lowerWins(played))).expect(200);

    const retiredId = semi.a.player!.id;
    const enrollment = (await detail()).enrollments.find((e: { player: { id: number } }) => e.player.id === retiredId);
    const preview = await auth(http().get(`/api/admin/tournaments/${tournamentId}/players/${enrollment.id}/retire-preview`)).expect(200);
    expect(preview.body.affected).toHaveLength(1);
    expect(preview.body.replacements).toEqual([]);

    await auth(http().post(`/api/admin/tournaments/${tournamentId}/players/${enrollment.id}/retire`)).send({ reason: 'Lesión' }).expect(200);
    const updated = (await knockout()).find((m) => m.id === semi.id)!;
    expect(updated.result).toMatchObject({ outcome: 'RETIRO', isAutomatic: true, winnerId: semi.b.player!.id });

    const again = await auth(http().post(`/api/admin/tournaments/${tournamentId}/players/${enrollment.id}/retire`)).send({ reason: 'Lesión' }).expect(409);
    expect(again.body.code).toBe('ALREADY_WITHDRAWN');
    const edit = await put(updated, win('B')).expect(409);
    expect(edit.body.code).toBe('AUTOMATIC_RESULT');
  });

  it('W.O. en la final: queda finalizada sin estadísticas', async () => {
    const final = (await knockout()).find((m) => m.round === 2)!;
    expect(final.a.player && final.b.player).toBeTruthy();
    await auth(http().post(`/api/admin/matches/${final.id}/walkover`)).send({ winnerSide: 'B', note: 'No se presentó' }).expect(200);
    const done = (await knockout()).find((m) => m.id === final.id)!;
    expect(done.status).toBe('FINALIZADA');
    expect(done.result).toMatchObject({ outcome: 'WO', winnerId: final.b.player!.id });
  });
});
