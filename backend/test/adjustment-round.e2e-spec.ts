/**
 * e2e de la ronda de ajuste y "Generar cuadro" contra la base real:
 *  - eliminación con "los que clasifiquen" (entrants AUTO): el fixture sale con el cuadro de los que
 *    clasificarían y la primera ronda se llama "Ronda de ajuste" cuando hay byes;
 *  - con retiros en los grupos, "Generar cuadro" (ADMIN+) lo rehace con los que realmente clasifican;
 *  - columna OBSERVACIÓN en las tablas cuando termina la fase de grupos;
 *  - con una partida de eliminación jugada ya no se puede rehacer (409 MATCHES_PLAYED).
 * Crea sus datos (prefijo "E2E Ajuste") y los borra al terminar.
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

interface Side { player: { id: number } | null; label: string }
interface MatchJson { id: number; order: number; round: number; roundName: string; groupId: number | null; status: string; a: Side; b: Side }
interface StandingJson { playerId: number; observation: string | null }

describe('Ronda de ajuste y "Generar cuadro" (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let token: string;
  let tournamentId: number;
  const playerIds: number[] = [];

  const http = () => request(app.getHttpServer());
  const auth = (req: request.Test) => req.set('Authorization', `Bearer ${token}`);

  // 9 jugadores → 3 grupos de 3 → 2 por grupo = 6 clasificados → cuadro de 8: 2 directos y ronda de ajuste
  const config: TournamentConfig = {
    version: 1,
    rules: { ...structuredClone(DEFAULT_RULES), distance: 20, inningsLimit: 40, tiebreakers: ['POINTS', 'GENERAL_AVERAGE'] },
    phases: [
      { type: 'GRUPOS', name: 'Grupos', groups: { mode: 'GROUP_COUNT', value: 3 }, legs: 1, qualifiersPerGroup: 2, bestRanked: null },
      { type: 'ELIMINACION', name: 'Eliminación', entrants: 'AUTO', pairing: 'RANKED', thirdPlaceMatch: false },
    ],
  };

  const detail = async () => (await auth(http().get(`/api/admin/tournaments/${tournamentId}`)).expect(200)).body;
  const knockout = async (): Promise<MatchJson[]> => (await detail()).phases[1].matches;
  /** Gana el de menor id 20 a 10; las entradas cambian por partida para que no haya empates entre grupos. */
  const playLowerWins = (m: MatchJson) => {
    const aWins = m.a.player!.id < m.b.player!.id;
    const innings = 10 + m.order;
    const run = (c: number) => Math.min(c, Math.ceil(c / innings) + 1);
    return auth(http().put(`/api/admin/matches/${m.id}/result`)).send({
      breakSide: aWins ? 'B' : 'A', // gana la amarilla: los dos juegan las mismas entradas
      caromsA: aWins ? 20 : 10, caromsB: aWins ? 10 : 20, inningsA: innings, inningsB: innings,
      highRunA: run(aWins ? 20 : 10), highRunB: run(aWins ? 10 : 20), highRunInningA: 1, highRunInningB: 1,
    });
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

    await prisma.tournament.deleteMany({ where: { name: { startsWith: 'E2E Ajuste' } } });
    await prisma.player.deleteMany({ where: { name: { startsWith: 'E2E Ajuste Jugador' } } });
    for (let i = 1; i <= 9; i++) {
      const name = `E2E Ajuste Jugador ${i}`;
      const p = await prisma.player.create({ data: { name, nameNormalized: normalizeText(name), city: 'E2E', cityNormalized: 'e2e' } });
      playerIds.push(p.id);
    }
  });

  afterAll(async () => {
    await prisma.tournament.deleteMany({ where: { name: { startsWith: 'E2E Ajuste' } } });
    await prisma.player.deleteMany({ where: { id: { in: playerIds } } });
    await app.close();
  });

  it('el fixture sale con el cuadro de los que clasificarían y la "Ronda de ajuste"', async () => {
    const created = await auth(http().post('/api/tournaments')).send({ name: 'E2E Ajuste Copa', startDate: '2026-12-01', config }).expect(201);
    tournamentId = created.body.id;
    for (const [i, playerId] of playerIds.entries()) {
      await auth(http().post(`/api/tournaments/${tournamentId}/players`)).send({ playerId, seed: i + 1 }).expect(201);
    }
    await auth(http().post(`/api/tournaments/${tournamentId}/fixture`)).expect(200);

    const d = await detail();
    expect(d.phases[1].settings.bracket).toMatchObject({ size: 8, byes: 2, entrants: 6, auto: true });
    expect(d.autoBracket).toMatchObject({ entrants: 6, qualifiers: 6, upToDate: true, playedMatches: 0 });
    expect(d.allowedActions.generateBracket).toBe(true);
    const ko: MatchJson[] = d.phases[1].matches;
    expect(ko.filter((m) => m.round === 1).map((m) => m.roundName)).toEqual(['Ronda de ajuste', 'Ronda de ajuste']);
    expect(ko.find((m) => m.round === 2)!.roundName).toBe('Semifinal');

    // Sin sesión no se puede
    await http().post(`/api/admin/tournaments/${tournamentId}/knockout`).expect(401);
  });

  it('con dos retiros en un grupo, "Generar cuadro" lo rehace con los que clasifican (5)', async () => {
    for (const status of ['PROGRAMADO', 'EN_CURSO']) {
      await auth(http().patch(`/api/tournaments/${tournamentId}/status`)).send({ status }).expect(200);
    }
    const group = (await detail()).phases[0].groups[0];
    for (const p of group.players.slice(0, 2)) {
      await auth(http().post(`/api/admin/tournaments/${tournamentId}/players/${p.enrollmentId}/retire`)).send({ reason: 'No viajó' }).expect(200);
    }
    const before = await detail();
    expect(before.autoBracket).toMatchObject({ entrants: 6, qualifiers: 5, upToDate: false });

    const res = await auth(http().post(`/api/admin/tournaments/${tournamentId}/knockout`)).expect(200);
    expect(res.body.phases[1].settings.bracket).toMatchObject({ size: 8, byes: 3, entrants: 5, auto: true });
    expect(res.body.autoBracket).toMatchObject({ entrants: 5, qualifiers: 5, upToDate: true });
    // La línea "Formato" usa los lugares reales del cuadro (no los 6 que daría el formato con todos)
    expect(res.body.formatSummary).toContain('Entran los que clasifiquen (5)');
    const list = (await auth(http().get('/api/admin/tournaments?status=EN_CURSO&limit=50')).expect(200)).body;
    expect(list.items.find((x: { id: number }) => x.id === tournamentId).formatSummary).toContain('Entran los que clasifiquen (5)');
    const ko: MatchJson[] = res.body.phases[1].matches;
    expect(ko).toHaveLength(4);
    expect(ko.filter((m) => m.roundName === 'Ronda de ajuste').map((m) => [m.a.label, m.b.label])).toEqual([['Clasificado nº4', 'Clasificado nº5']]);
  });

  it('al terminar los grupos, la OBSERVACIÓN dice quién va directo, quién juega el ajuste y quién queda eliminado', async () => {
    for (const m of (await detail()).phases[0].matches as MatchJson[]) {
      if (m.status === 'PENDIENTE' && m.a.player && m.b.player) await playLowerWins(m).expect(200);
    }
    const d = await detail();
    expect(d.unresolvedTies).toEqual([]);
    const rows: StandingJson[] = d.phases[0].groups.flatMap((g: { standings: StandingJson[] }) => g.standings);
    const count = (text: string) => rows.filter((r) => r.observation === text).length;
    expect(count('Directo a semifinal')).toBe(3);
    expect(count('Ronda de ajuste')).toBe(2);
    expect(count('Eliminado')).toBe(4);
    // La tabla general muestra lo mismo; la vista pública también
    const overall: StandingJson[] = d.phases[0].overallStandings;
    expect(overall.filter((r) => r.observation === 'Ronda de ajuste')).toHaveLength(2);
    const pub = (await http().get(`/api/tournaments/${tournamentId}`).expect(200)).body;
    expect(pub.phases[0].groups[0].standings[0].observation).not.toBeNull();
  });

  it('con una partida de eliminación jugada ya no se puede rehacer el cuadro', async () => {
    const [ajuste] = (await knockout()).filter((m) => m.round === 1);
    await playLowerWins(ajuste).expect(200);
    const d = await detail();
    expect(d.allowedActions.generateBracket).toBe(false);
    const res = await auth(http().post(`/api/admin/tournaments/${tournamentId}/knockout`)).expect(409);
    expect(res.body.code).toBe('MATCHES_PLAYED');
    expect(res.body.message).toContain('de eliminación');
  });
});
