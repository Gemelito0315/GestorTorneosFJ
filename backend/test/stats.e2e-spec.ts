/**
 * e2e de estadísticas contra la base real. Arma un torneo propio (prefijo "E2E Stats") con hándicap,
 * un empate, un W.O., un retiro y una semifinal con tiros de desempate, y verifica que:
 *  - las estadísticas por fase de cada jugador coinciden fila por fila con la tabla de posiciones;
 *  - W.O., retiros, ventaja del hándicap y desempate no entran en carambolas/entradas/promedio/serie
 *    (pero sí en PJ/PG/PP);
 *  - el mejor promedio particular y la mayor serie salen de la partida correcta;
 *  - el ranking de promedio general exige el mínimo de partidas;
 *  - el cara a cara es simétrico;
 *  - la posición final precalculada (campeón, retirado, eliminado en grupos).
 * Todo se borra al terminar.
 */
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import { normalizeText } from './../src/common/utils/text.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { DEFAULT_CATEGORY_DISTANCES } from './../src/tournaments/engine/categories.js';
import type { TournamentConfig } from './../src/tournaments/engine/config.types.js';
import { advantages, matchContext } from './../src/tournaments/engine/match-result.js';
import { DEFAULT_RULES } from './../src/tournaments/engine/templates.js';
import { compareBestMatch, compareHighRun } from './../src/stats/stats-math.js';

interface Side { player: { id: number; name: string } | null }
interface MatchJson {
  id: number;
  round: number;
  groupId: number | null;
  status: string;
  a: Side;
  b: Side;
  result: { winnerId: number | null; outcome: string | null };
}
interface StatLine {
  played: number; won: number; drawn: number; lost: number; playedWithStats: number;
  caroms: number; caromsAgainst: number; innings: number; average: number; highRun: number;
  highRunInning: number | null; bestMatchAverage: number;
}
interface HistoryItem {
  matchId: number; playedAt: string | null; ending: string; result: string;
  caromsFor: number | null; caromsAgainst: number | null; innings: number | null; highRun: number | null;
  highRunInning: number | null; average: number | null; advantageFor: number; tiebreakFor: number | null; opponent: { id: number };
}

describe('Estadísticas (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let token: string;
  let tournamentId: number;
  const playerIds: number[] = [];
  const CITY = 'E2E Ciudad Estadística';
  /** Jugador con hándicap: juega a 15 (los demás a 20) → arranca con +5. */
  let handicapPlayer: number;
  let retiredPlayer: number;
  let championId: number;

  const http = () => request(app.getHttpServer());
  const auth = (req: request.Test) => req.set('Authorization', `Bearer ${token}`);
  const target = (id: number) => (id === handicapPlayer ? 15 : 20);

  const config: TournamentConfig = {
    version: 1,
    rules: { ...structuredClone(DEFAULT_RULES), distance: 20, inningsLimit: 40, allowDraws: true, handicap: true },
    phases: [
      { type: 'GRUPOS', name: 'Grupos', groups: { mode: 'GROUP_COUNT', value: 2 }, legs: 1, qualifiersPerGroup: 2, bestRanked: null },
      { type: 'ELIMINACION', name: 'Final', entrants: 4, pairing: 'GROUP_CROSS', thirdPlaceMatch: false },
    ],
  };

  const adminDetail = async () => (await auth(http().get(`/api/admin/tournaments/${tournamentId}`)).expect(200)).body;
  const allMatches = async (): Promise<MatchJson[]> =>
    (await adminDetail()).phases.flatMap((p: { matches: MatchJson[] }) => p.matches);
  const put = (m: MatchJson, body: object) => auth(http().put(`/api/admin/matches/${m.id}/result`)).send(body).expect(200);
  const run = (caroms: number, innings: number) => Math.min(caroms, Math.ceil(caroms / innings) + 2);

  /**
   * Gana `side` llegando a SU distancia en 25 entradas; el otro hace 10.
   * Por defecto el ganador es la amarilla (los dos juegan 25 entradas). Con `whiteWins` sale con la blanca y,
   * en una fase sin contrasalida (eliminación), el perdedor termina con 24 entradas.
   */
  const win = (m: MatchJson, side: 'A' | 'B', o: { whiteWins?: boolean } = {}) => {
    const [a, b] = [m.a.player!.id, m.b.player!.id];
    const caromsA = side === 'A' ? target(a) : 10;
    const caromsB = side === 'B' ? target(b) : 10;
    const other = side === 'A' ? 'B' : 'A';
    const loserInnings = o.whiteWins ? 24 : 25;
    const inningsA = side === 'A' ? 25 : loserInnings;
    const inningsB = side === 'B' ? 25 : loserInnings;
    return put(m, {
      breakSide: o.whiteWins ? side : other,
      caromsA, caromsB, inningsA, inningsB,
      highRunA: run(caromsA, inningsA), highRunB: run(caromsB, inningsB),
      // Distinta en cada partida, para comprobar que ENT. SERIE es la de la primera vez
      highRunInningA: 1 + (m.id % 20), highRunInningB: 2 + (m.id % 20),
    });
  };
  /** La blanca (A) llega a su distancia y la amarilla iguala en la contrasalida → empate. */
  const draw = (m: MatchJson) => {
    const [a, b] = [target(m.a.player!.id), target(m.b.player!.id)];
    return put(m, {
      breakSide: 'A', caromsA: a, caromsB: b, inningsA: 30, inningsB: 30,
      highRunA: run(a, 30), highRunB: run(b, 30), highRunInningA: 1, highRunInningB: 30,
    });
  };
  /** Igualados en puntaje (con la ventaja) al límite de 40 entradas; desempate 2-1 para A. */
  const tieWithTiebreak = (m: MatchJson) => {
    const adv = advantages(matchContext({ distance: 20, handicap: true, inningsLimit: 40, allowDraws: false }, target(m.a.player!.id), target(m.b.player!.id), false));
    const caromsA = 10;
    const caromsB = caromsA + adv.A - adv.B;
    return put(m, {
      breakSide: 'A', caromsA, caromsB, inningsA: 40, inningsB: 40,
      highRunA: run(caromsA, 40), highRunB: run(caromsB, 40), highRunInningA: 40, highRunInningB: 2, tiebreakA: 2, tiebreakB: 1,
    });
  };

  const stats = async (id: number) => (await http().get(`/api/players/${id}/stats`).expect(200)).body;
  const history = async (id: number, query = ''): Promise<{ items: HistoryItem[]; total: number }> =>
    (await http().get(`/api/players/${id}/matches?limit=50${query}`).expect(200)).body;
  const tournamentStats = async (id: number) =>
    (await stats(id)).tournaments.find((t: { id: number }) => t.id === tournamentId);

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

    await prisma.tournament.deleteMany({ where: { name: { startsWith: 'E2E Stats' } } });
    await prisma.player.deleteMany({ where: { name: { startsWith: 'E2E Stats Jugador' } } });
    for (let i = 1; i <= 6; i++) {
      const name = `E2E Stats Jugador ${i}`;
      const p = await prisma.player.create({
        data: { name, nameNormalized: normalizeText(name), city: CITY, cityNormalized: normalizeText(CITY) },
      });
      playerIds.push(p.id);
    }
    handicapPlayer = playerIds[0];

    const created = await auth(http().post('/api/tournaments'))
      .send({
        name: 'E2E Stats Copa', startDate: '2026-12-01', config,
        // Hándicap por categoría: el jugador de Especial juega a 15 y los de Tercera a 20
        categoryDistances: { ...DEFAULT_CATEGORY_DISTANCES, ESPECIAL: 15, TERCERA: 20 },
      })
      .expect(201);
    tournamentId = created.body.id;
    for (const [i, playerId] of playerIds.entries()) {
      await auth(http().post(`/api/tournaments/${tournamentId}/players`))
        .send({ playerId, seed: i + 1, category: playerId === handicapPlayer ? 'ESPECIAL' : 'TERCERA' })
        .expect(201);
    }
    await auth(http().post(`/api/tournaments/${tournamentId}/fixture`)).expect(200);
    for (const status of ['PROGRAMADO', 'EN_CURSO']) {
      await auth(http().patch(`/api/tournaments/${tournamentId}/status`)).send({ status }).expect(200);
    }

    // ── Grupos ──
    const groups = (await allMatches()).filter((m) => m.groupId !== null);
    const groupIds = [...new Set(groups.map((m) => m.groupId))];
    const ofGroup = (gid: number | null) => groups.filter((m) => m.groupId === gid).sort((x, y) => x.id - y.id);
    const withHandicap = groupIds.find((gid) => ofGroup(gid).some((m) => [m.a.player!.id, m.b.player!.id].includes(handicapPlayer)))!;
    const [g1, g2] = [ofGroup(withHandicap), ofGroup(groupIds.find((g) => g !== withHandicap)!)];

    await draw(g1[0]);
    await auth(http().post(`/api/admin/matches/${g1[1].id}/walkover`)).send({ winnerSide: 'A', note: 'No se presentó' }).expect(200);
    await win(g1[2], 'B');

    await win(g2[0], 'A');
    retiredPlayer = g2[1].a.player!.id;
    const enrollment = (await adminDetail()).enrollments.find((e: { player: { id: number } }) => e.player.id === retiredPlayer);
    await auth(http().post(`/api/admin/tournaments/${tournamentId}/players/${enrollment.id}/retire`)).send({ reason: 'Lesión' }).expect(200);
    for (const m of (await allMatches()).filter((x) => x.groupId === g2[0].groupId && x.status !== 'FINALIZADA')) await win(m, 'A');

    // ── Eliminación: una semifinal con desempate, la otra normal, y la final ──
    const semis = (await allMatches()).filter((m) => m.groupId === null && m.round === 1).sort((x, y) => x.id - y.id);
    expect(semis.every((m) => m.a.player && m.b.player)).toBe(true);
    await tieWithTiebreak(semis[0]);
    await win(semis[1], 'A');
    const final = (await allMatches()).find((m) => m.groupId === null && m.round === 2)!;
    await win(final, 'B', { whiteWins: true }); // sin contrasalida: A (amarilla) queda con 24 entradas
    championId = final.b.player!.id;
  });

  afterAll(async () => {
    await prisma.tournament.deleteMany({ where: { name: { startsWith: 'E2E Stats' } } });
    await prisma.player.deleteMany({ where: { id: { in: playerIds } } });
    await app.close();
  });

  it('son públicas: sin sesión 200; jugador inexistente 404; comparar consigo mismo 400', async () => {
    await http().get(`/api/players/${playerIds[0]}/stats`).expect(200);
    await http().get('/api/players/99999999/stats').expect(404);
    const same = await http().get(`/api/players/${playerIds[0]}/head-to-head/${playerIds[0]}`).expect(400);
    expect(same.body.code).toBe('VALIDATION_ERROR');
    const ranking = await http().get('/api/stats/ranking?type=OTRO').expect(400);
    expect(ranking.body.code).toBe('VALIDATION_ERROR');
  });

  it('las estadísticas de la fase de grupos coinciden con la tabla de posiciones de cada jugador', async () => {
    const detail = (await http().get(`/api/tournaments/${tournamentId}`).expect(200)).body;
    const groupPhase = detail.phases.find((p: { type: string }) => p.type === 'GRUPOS');
    const rows = groupPhase.groups.flatMap((g: { standings: unknown[] }) => g.standings) as (StatLine & {
      playerId: number; caromsFor: number;
    })[];
    expect(rows).toHaveLength(6);
    for (const row of rows) {
      const t = await tournamentStats(row.playerId);
      const phase = t.phases.find((p: { phaseId: number }) => p.phaseId === groupPhase.id);
      expect(phase.stats).toMatchObject({
        played: row.played,
        won: row.won,
        drawn: row.drawn,
        lost: row.lost,
        playedWithStats: row.playedWithStats,
        caroms: row.caromsFor,
        caromsAgainst: row.caromsAgainst,
        innings: row.innings,
        average: row.average,
        highRun: row.highRun,
        highRunInning: row.highRunInning,
        bestMatchAverage: row.bestMatchAverage,
      });
    }
  });

  it('W.O., retiro, ventaja y desempate: cuentan para PJ/PG/PP pero no para los números', async () => {
    const endings = new Set<string>();
    for (const id of playerIds) {
      const s = await stats(id);
      const h = await history(id);
      h.items.forEach((i) => endings.add(i.ending));
      const withNumbers = h.items.filter((i) => i.ending === 'NORMAL' || i.ending === 'DESEMPATE');
      const sum = (f: (i: HistoryItem) => number) => withNumbers.reduce((acc, i) => acc + f(i), 0);

      expect(s.overall.played).toBe(h.total);
      expect(s.overall.won).toBe(h.items.filter((i) => i.result === 'G').length);
      expect(s.overall.lost).toBe(h.items.filter((i) => i.result === 'P').length);
      expect(s.overall.playedWithStats).toBe(withNumbers.length);
      expect(s.overall.caroms).toBe(sum((i) => i.caromsFor!)); // ni ventaja ni tiros de desempate
      expect(s.overall.innings).toBe(sum((i) => i.innings!));
      expect(s.overall.highRun).toBe(Math.max(0, ...withNumbers.map((i) => i.highRun!)));
      for (const i of h.items.filter((x) => x.ending === 'WO' || x.ending === 'RETIRO')) {
        expect(i).toMatchObject({ caromsFor: null, innings: null, average: null, highRun: null });
      }
    }
    expect([...endings].sort()).toEqual(['DESEMPATE', 'NORMAL', 'RETIRO', 'WO']);

    // Hándicap: juega a 15 con +5; sus carambolas son las reales (nunca más de 15 por partida)
    const h = await history(handicapPlayer);
    const played = h.items.filter((i) => i.ending === 'NORMAL' || i.ending === 'DESEMPATE');
    expect(played.length).toBeGreaterThan(0);
    for (const i of played) {
      expect(i.advantageFor).toBe(5);
      expect(i.caromsFor!).toBeLessThanOrEqual(15);
    }
  });

  it('mejor promedio particular y mayor serie: la partida correcta de su historial', async () => {
    for (const id of playerIds) {
      const s = await stats(id);
      const marks = (await history(id)).items
        .filter((i) => i.innings !== null)
        .map((i) => ({ matchId: i.matchId, caroms: i.caromsFor!, innings: i.innings!, highRun: i.highRun!, highRunInning: i.highRunInning, playedAt: i.playedAt ? new Date(i.playedAt) : null }));
      if (!marks.length) {
        expect(s.bestMatch).toBeNull();
        continue;
      }
      const bestAvg = [...marks].sort(compareBestMatch)[0];
      const bestRun = [...marks].sort(compareHighRun)[0];
      expect(s.bestMatch).toMatchObject({ matchId: bestAvg.matchId, caroms: bestAvg.caroms, innings: bestAvg.innings });
      expect(s.bestMatch.tournament.id).toBe(tournamentId);
      expect(s.highRunMatch).toMatchObject({ matchId: bestRun.matchId, highRun: bestRun.highRun, highRunInning: bestRun.highRunInning });
      // Perfil: la entrada de la mayor serie y el promedio particular salen de esas mismas partidas
      expect(s.overall.highRunInning).toBe(bestRun.highRunInning);
      expect(s.overall.bestMatchAverage).toBe(s.bestMatch.average);
    }
  });

  it('ranking de serie: la partida es la primera vez que hizo su mayor serie, con su entrada', async () => {
    const res = await http().get(`/api/stats/ranking?type=SERIE&tournamentId=${tournamentId}`).expect(200);
    expect(res.body.items.length).toBeGreaterThan(0);
    for (const item of res.body.items) {
      const marks = (await history(item.player.id, `&tournamentId=${tournamentId}`)).items
        .filter((i) => i.innings !== null)
        .map((i) => ({ matchId: i.matchId, caroms: i.caromsFor!, innings: i.innings!, highRun: i.highRun!, highRunInning: i.highRunInning, playedAt: i.playedAt ? new Date(i.playedAt) : null }));
      const first = [...marks].sort(compareHighRun)[0];
      expect(item.match).toMatchObject({ matchId: first.matchId, highRun: first.highRun, highRunInning: first.highRunInning });
    }
  });

  it('ranking de promedio general: solo quienes llegan al mínimo de partidas (3 al filtrar por torneo)', async () => {
    const res = await http()
      .get(`/api/stats/ranking?type=PROMEDIO&tournamentId=${tournamentId}&city=${encodeURIComponent('e2e ciudad estadistica')}&limit=50`)
      .expect(200);
    expect(res.body.minMatches).toBe(3);

    const expected: number[] = [];
    const excluded: number[] = [];
    for (const id of playerIds) {
      const t = await tournamentStats(id);
      (t.stats.playedWithStats >= 3 ? expected : excluded).push(id);
    }
    const ids = res.body.items.map((i: { player: { id: number } }) => i.player.id);
    expect(ids.sort((x: number, y: number) => x - y)).toEqual(expected.sort((x, y) => x - y));
    expect(excluded.length).toBeGreaterThan(0);
    for (const i of res.body.items) expect(i.matches).toBeGreaterThanOrEqual(3);
    const averages = res.body.items.map((i: { average: number }) => i.average);
    expect(averages).toEqual([...averages].sort((a, b) => b - a));

    // Sin torneo el mínimo es el global (5): ninguno de estos jugadores llega
    const global = await http().get(`/api/stats/ranking?type=PROMEDIO&city=${encodeURIComponent(CITY)}`).expect(200);
    expect(global.body).toMatchObject({ minMatches: 5, total: 0 });

    // Promedio particular y serie no tienen mínimo: todos los que jugaron con números
    const particular = await http().get(`/api/stats/ranking?type=PARTICULAR&tournamentId=${tournamentId}&limit=50`).expect(200);
    const withNumbers = [];
    for (const id of playerIds) if ((await tournamentStats(id)).stats.playedWithStats > 0) withNumbers.push(id);
    expect(particular.body.total).toBe(withNumbers.length);
    expect(particular.body.minMatches).toBeNull();
  });

  it('cara a cara: victorias y estadísticas simétricas, y el historial filtrado por rival', async () => {
    const final = (await allMatches()).find((m) => m.groupId === null && m.round === 2)!;
    const [a, b] = [final.a.player!.id, final.b.player!.id];
    const h2h = (await http().get(`/api/players/${a}/head-to-head/${b}`).expect(200)).body;
    expect(h2h.played).toBeGreaterThanOrEqual(1);
    expect(h2h.a.player.id).toBe(a);
    expect(h2h.a.stats.won).toBe(h2h.b.stats.lost);
    expect(h2h.b.stats.won).toBe(h2h.a.stats.lost);
    expect(h2h.a.stats.drawn).toBe(h2h.draws);
    expect(h2h.a.stats.caroms).toBe(h2h.b.stats.caromsAgainst);
    // Entradas por jugador: en la final B salió con la blanca y llegó, y A (sin contrasalida) jugó una menos
    expect(h2h.a.stats.innings).toBe(h2h.b.stats.innings - 1);
    expect(h2h.b.stats.won).toBeGreaterThanOrEqual(1); // b ganó la final
    const list = await history(a, `&opponentId=${b}`);
    expect(list.total).toBe(h2h.played);
    expect(list.items.every((i) => i.opponent.id === b)).toBe(true);
  });

  it('posición final precalculada: campeón, retirado y eliminados en grupos', async () => {
    const champion = await stats(championId);
    expect(champion.titles).toBe(1);
    expect((await tournamentStats(championId)).placement).toMatchObject({ kind: 'CAMPEON', rank: 1, decided: true });
    expect((await tournamentStats(retiredPlayer)).placement).toMatchObject({ kind: 'RETIRADO', withdrawn: true });

    const kinds = [];
    for (const id of playerIds) kinds.push((await tournamentStats(id)).placement.kind);
    expect(kinds.filter((k) => k === 'SUBCAMPEON')).toHaveLength(1);
    expect(kinds.filter((k) => k === 'ELIMINADO').length).toBeGreaterThanOrEqual(2); // semifinal + grupos
  });
});
