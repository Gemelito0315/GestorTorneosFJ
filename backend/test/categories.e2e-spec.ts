/**
 * e2e de categorías y hándicap (bloque B) contra la base real. Arma sus propios jugadores y torneos
 * (prefijo "E2E Cat") y verifica que:
 *  - con hándicap la categoría es obligatoria y la distancia sale SIEMPRE de la tabla del torneo;
 *  - si la ficha no tenía categoría, se le guarda la de la inscripción;
 *  - el SUPER_ADMIN cambia la tabla (recalcula las distancias) hasta que se juega la primera partida;
 *  - la categoría de un inscrito se bloquea en cuanto ese jugador jugó;
 *  - la categoría es pública y filtra el buscador y el ranking.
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
import { DEFAULT_RULES } from './../src/tournaments/engine/templates.js';

interface Enrollment { id: number; category: string | null; targetPoints: number | null; hasPlayed: boolean; player: { id: number } }

describe('Categorías y hándicap (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let token: string;
  const ids: Record<'a' | 'b' | 'c', number> = { a: 0, b: 0, c: 0 };
  const CITY = 'E2E Ciudad Categorías';

  const http = () => request(app.getHttpServer());
  const auth = (req: request.Test) => req.set('Authorization', `Bearer ${token}`);
  const league = (handicap: boolean): TournamentConfig => ({
    version: 1,
    rules: { ...structuredClone(DEFAULT_RULES), distance: 20, inningsLimit: 40, allowDraws: true, handicap },
    phases: [{ type: 'TODOS_CONTRA_TODOS', name: 'Liga', legs: 1, qualifiers: 0 }],
  });
  const detail = async (id: number) => (await auth(http().get(`/api/admin/tournaments/${id}`)).expect(200)).body;
  const enrollmentOf = async (tid: number, playerId: number): Promise<Enrollment> =>
    (await detail(tid)).enrollments.find((e: Enrollment) => e.player.id === playerId);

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

    await prisma.tournament.deleteMany({ where: { name: { startsWith: 'E2E Cat' } } });
    await prisma.player.deleteMany({ where: { name: { startsWith: 'E2E Cat Jugador' } } });
    for (const [key, category] of [['a', 'PRIMERA'], ['b', null], ['c', 'TERCERA']] as const) {
      const name = `E2E Cat Jugador ${key.toUpperCase()}`;
      const p = await prisma.player.create({
        data: { name, nameNormalized: normalizeText(name), city: CITY, cityNormalized: normalizeText(CITY), category },
      });
      ids[key] = p.id;
    }
  });

  afterAll(async () => {
    await prisma.tournament.deleteMany({ where: { name: { startsWith: 'E2E Cat' } } });
    await prisma.player.deleteMany({ where: { id: { in: Object.values(ids) } } });
    await app.close();
  });

  it('la ficha guarda la categoría; es pública y filtra el buscador', async () => {
    const profile = await http().get(`/api/players/${ids.a}`).expect(200);
    expect(profile.body.category).toBe('PRIMERA');
    const search = await http().get(`/api/players?city=${encodeURIComponent(CITY)}&category=PRIMERA`).expect(200);
    expect(search.body.items.map((p: { id: number }) => p.id)).toEqual([ids.a]);
    const bad = await http().get('/api/players?category=CUARTA').expect(400);
    expect(bad.body.code).toBe('VALIDATION_ERROR');
    const ranking = await http().get('/api/stats/ranking?type=SERIE&category=ELITE').expect(200);
    expect(ranking.body.items.every((r: { player: { category: string } }) => r.player.category === 'ELITE')).toBe(true);
  });

  it('sin hándicap no hay categorías ni tabla', async () => {
    const t = await auth(http().post('/api/tournaments')).send({ name: 'E2E Cat Sin', startDate: '2026-12-01', config: league(false) }).expect(201);
    expect(t.body.categoryDistances).toBeNull();
    const res = await auth(http().post(`/api/tournaments/${t.body.id}/players`)).send({ playerId: ids.a, category: 'PRIMERA' }).expect(400);
    expect(res.body.code).toBe('HANDICAP_DISABLED');
    await auth(http().post(`/api/tournaments/${t.body.id}/players`)).send({ playerId: ids.a }).expect(201);
    expect(await enrollmentOf(t.body.id, ids.a)).toMatchObject({ category: null, targetPoints: null });
    await auth(http().put(`/api/tournaments/${t.body.id}/category-distances`)).send(DEFAULT_CATEGORY_DISTANCES).expect(400);
  });

  it('con hándicap: distancia por categoría, tabla editable hasta la primera partida y categoría bloqueada al jugar', async () => {
    const t = await auth(http().post('/api/tournaments')).send({ name: 'E2E Cat Copa', startDate: '2026-12-01', config: league(true) }).expect(201);
    const tid: number = t.body.id;
    expect(t.body.categoryDistances).toEqual(DEFAULT_CATEGORY_DISTANCES);
    expect(t.body.allowedActions.editCategoryDistances).toBe(true);

    // A: categoría de su ficha (Primera = 26)
    await auth(http().post(`/api/tournaments/${tid}/players`)).send({ playerId: ids.a }).expect(201);
    expect(await enrollmentOf(tid, ids.a)).toMatchObject({ category: 'PRIMERA', targetPoints: 26 });

    // B: sin categoría en la ficha → obligatoria; la elegida queda también en su ficha
    const missing = await auth(http().post(`/api/tournaments/${tid}/players`)).send({ playerId: ids.b }).expect(400);
    expect(missing.body.code).toBe('CATEGORY_REQUIRED');
    await auth(http().post(`/api/tournaments/${tid}/players`)).send({ playerId: ids.b, category: 'SEGUNDA' }).expect(201);
    expect(await enrollmentOf(tid, ids.b)).toMatchObject({ category: 'SEGUNDA', targetPoints: 22 });
    expect((await prisma.player.findUniqueOrThrow({ where: { id: ids.b } })).category).toBe('SEGUNDA');

    // C: se inscribe en otra categoría que la de su ficha; la ficha no cambia
    await auth(http().post(`/api/tournaments/${tid}/players`)).send({ playerId: ids.c, category: 'ESPECIAL' }).expect(201);
    expect(await enrollmentOf(tid, ids.c)).toMatchObject({ category: 'ESPECIAL', targetPoints: 18 });
    expect((await prisma.player.findUniqueOrThrow({ where: { id: ids.c } })).category).toBe('TERCERA');

    // Ya no se escribe la distancia a mano
    const manual = await auth(http().patch(`/api/tournaments/${tid}/players/${(await enrollmentOf(tid, ids.a)).id}`)).send({ targetPoints: 10 }).expect(400);
    expect(manual.body.code).toBe('VALIDATION_ERROR');

    // Tabla: incompleta → 400; válida → recalcula a los inscritos
    const { ELITE: _, ...incomplete } = DEFAULT_CATEGORY_DISTANCES;
    await auth(http().put(`/api/tournaments/${tid}/category-distances`)).send(incomplete).expect(400);
    await auth(http().put(`/api/tournaments/${tid}/category-distances`)).send({ ...DEFAULT_CATEGORY_DISTANCES, PRIMERA: 30 }).expect(200);
    expect(await enrollmentOf(tid, ids.a)).toMatchObject({ targetPoints: 30 });

    // Cambiar la categoría de B (todavía no jugó)
    const eb = await enrollmentOf(tid, ids.b);
    await auth(http().patch(`/api/tournaments/${tid}/players/${eb.id}/category`)).send({ category: 'ELITE' }).expect(200);
    expect(await enrollmentOf(tid, ids.b)).toMatchObject({ category: 'ELITE', targetPoints: 28 });

    // Se juega A–B (W.O.)
    await auth(http().post(`/api/tournaments/${tid}/fixture`)).expect(200);
    for (const status of ['PROGRAMADO', 'EN_CURSO']) {
      await auth(http().patch(`/api/tournaments/${tid}/status`)).send({ status }).expect(200);
    }
    const matches = (await detail(tid)).phases[0].matches as { id: number; a: { player: { id: number } }; b: { player: { id: number } } }[];
    const ab = matches.find((m) => [m.a.player.id, m.b.player.id].sort((x, y) => x - y).join() === [ids.a, ids.b].sort((x, y) => x - y).join())!;
    await auth(http().post(`/api/admin/matches/${ab.id}/walkover`)).send({ winnerSide: 'A', note: 'No se presentó' }).expect(200);

    const after = await detail(tid);
    expect(after.allowedActions.editCategoryDistances).toBe(false);
    const locked = await auth(http().put(`/api/tournaments/${tid}/category-distances`)).send(DEFAULT_CATEGORY_DISTANCES).expect(409);
    expect(locked.body.message).toContain('primera partida');
    expect(await enrollmentOf(tid, ids.a)).toMatchObject({ targetPoints: 30, hasPlayed: true });

    const ea = await enrollmentOf(tid, ids.a);
    const catLocked = await auth(http().patch(`/api/tournaments/${tid}/players/${ea.id}/category`)).send({ category: 'TERCERA' }).expect(409);
    expect(catLocked.body.code).toBe('CATEGORY_LOCKED');

    // C todavía no jugó: su categoría se puede cambiar
    const ec = await enrollmentOf(tid, ids.c);
    expect(ec.hasPlayed).toBe(false);
    await auth(http().patch(`/api/tournaments/${tid}/players/${ec.id}/category`)).send({ category: 'TERCERA' }).expect(200);
    expect(await enrollmentOf(tid, ids.c)).toMatchObject({ category: 'TERCERA', targetPoints: 20 });
  });
});
