import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { bootTestApp, cleanAll, loginAsSeedAdmin } from './helpers.js';

describe('Partidas por sets (2 de 3, progreso parcial, desempates y puntaje 3/2/1)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let token: string;

  beforeAll(async () => {
    ({ app, prisma } = await bootTestApp());
    await cleanAll(prisma);
    token = await loginAsSeedAdmin(app);
  });

  afterAll(async () => {
    await cleanAll(prisma);
    await app.close();
  });

  const auth = () => ({ Authorization: `Bearer ${token}` });

  async function createPlayer(name: string) {
    const res = await request(app.getHttpServer())
      .post('/api/players')
      .set(auth())
      .send({ name, city: 'Bogotá' })
      .expect(201);
    return res.body.id as number;
  }

  it('guarda sets parciales en juego, finaliza al llegar a 2-0, asigna 3/2/1 pts y soporta desempates', async () => {
    const p1 = await createPlayer('Set Uno');
    const p2 = await createPlayer('Set Dos');
    const p3 = await createPlayer('Set Tres');

    const tRes = await request(app.getHttpServer())
      .post('/api/tournaments')
      .set(auth())
      .send({
        name: 'Abierto por Sets',
        startDate: '2026-12-20',
        config: {
          version: 1,
          rules: {
            distance: 15,
            inningsLimit: 20,
            allowDraws: true,
            points: { win: 3, draw: 2, loss: 1 },
            tiebreakers: ['POINTS', 'SET_DIFFERENCE', 'GENERAL_AVERAGE'],
            handicap: false,
            equalizingInning: true,
            bestOfSets: 3,
            setTiebreakMode: 'CHOICE',
          },
          phases: [
            { type: 'TODOS_CONTRA_TODOS', name: 'Liga por sets', legs: 1, qualifiers: 0 },
          ],
        },
      })
      .expect(201);
    const tid = tRes.body.id as number;

    for (const playerId of [p1, p2, p3]) {
      await request(app.getHttpServer()).post(`/api/tournaments/${tid}/players`).set(auth()).send({ playerId }).expect(201);
    }
    await request(app.getHttpServer()).post(`/api/tournaments/${tid}/fixture`).set(auth()).expect(201);
    await request(app.getHttpServer()).patch(`/api/tournaments/${tid}/status`).set(auth()).send({ status: 'PROGRAMADO' }).expect(200);
    await request(app.getHttpServer()).patch(`/api/tournaments/${tid}/status`).set(auth()).send({ status: 'EN_CURSO' }).expect(200);

    const detail = await request(app.getHttpServer()).get(`/api/admin/tournaments/${tid}`).set(auth()).expect(200);
    const matches = detail.body.phases[0].matches as { id: number; a: { player: { id: number } }; b: { player: { id: number } } }[];
    expect(matches).toHaveLength(3);

    const m1 = matches[0];
    const m2 = matches[1];
    const m3 = matches[2];

    // 1) Progreso parcial en m1: Set 1 ganado por A -> partida queda EN_JUEGO con setsA=1, setsB=0
    await request(app.getHttpServer())
      .put(`/api/admin/matches/${m1.id}/sets`)
      .set(auth())
      .send({
        allowPartial: true,
        sets: [
          { setNumber: 1, breakSide: 'A', caromsA: 15, caromsB: 10, inningsA: 10, inningsB: 10, highRunA: 4, highRunB: 3, highRunInningA: 2, highRunInningB: 4 },
        ],
      })
      .expect(200);

    let m1Detail = await request(app.getHttpServer()).get(`/api/admin/matches/${m1.id}`).set(auth()).expect(200);
    expect(m1Detail.body.match.status).toBe('EN_JUEGO');
    expect(m1Detail.body.match.result.setsA).toBe(1);
    expect(m1Detail.body.match.result.setsB).toBe(0);
    expect(m1Detail.body.match.result.sets).toHaveLength(1);

    // 2) Completar Set 2 ganado por A -> m1 FINALIZADA 2-0 (ganador 3 pts, perdedor 1 pt)
    await request(app.getHttpServer())
      .put(`/api/admin/matches/${m1.id}/sets`)
      .set(auth())
      .send({
        sets: [
          { setNumber: 1, breakSide: 'A', caromsA: 15, caromsB: 10, inningsA: 10, inningsB: 10, highRunA: 4, highRunB: 3, highRunInningA: 2, highRunInningB: 4 },
          { setNumber: 2, breakSide: 'B', caromsA: 15, caromsB: 9, inningsA: 12, inningsB: 12, highRunA: 5, highRunB: 2, highRunInningA: 3, highRunInningB: 1 },
        ],
      })
      .expect(200);

    m1Detail = await request(app.getHttpServer()).get(`/api/admin/matches/${m1.id}`).set(auth()).expect(200);
    expect(m1Detail.body.match.status).toBe('FINALIZADA');
    expect(m1Detail.body.match.result.setsA).toBe(2);
    expect(m1Detail.body.match.result.setsB).toBe(0);
    expect(m1Detail.body.match.result.caromsA).toBe(30);
    expect(m1Detail.body.match.result.inningsA).toBe(22);

    // 3) m2: empate en sets (1-1 y set 3 empatado) resuelto dejando EMPATE (DRAW -> 2 pts c/u)
    await request(app.getHttpServer())
      .put(`/api/admin/matches/${m2.id}/sets`)
      .set(auth())
      .send({
        setTiebreakAction: 'DRAW',
        sets: [
          { setNumber: 1, breakSide: 'A', caromsA: 15, caromsB: 8, inningsA: 10, inningsB: 10, highRunA: 4, highRunB: 2, highRunInningA: 2, highRunInningB: 4 },
          { setNumber: 2, breakSide: 'B', caromsA: 7, caromsB: 15, inningsA: 10, inningsB: 10, highRunA: 2, highRunB: 5, highRunInningA: 1, highRunInningB: 3 },
          { setNumber: 3, breakSide: 'A', caromsA: 15, caromsB: 15, inningsA: 10, inningsB: 10, highRunA: 4, highRunB: 4, highRunInningA: 2, highRunInningB: 6 },
        ],
      })
      .expect(200);

    // 4) m3: empate en sets resuelto con TIROS DE SALIDA ("PENALTIES")
    await request(app.getHttpServer())
      .put(`/api/admin/matches/${m3.id}/sets`)
      .set(auth())
      .send({
        setTiebreakAction: 'PENALTIES',
        tiebreakA: 1,
        tiebreakB: 3,
        sets: [
          { setNumber: 1, breakSide: 'A', caromsA: 15, caromsB: 11, inningsA: 10, inningsB: 10, highRunA: 4, highRunB: 3, highRunInningA: 1, highRunInningB: 2 },
          { setNumber: 2, breakSide: 'B', caromsA: 10, caromsB: 15, inningsA: 10, inningsB: 10, highRunA: 3, highRunB: 4, highRunInningA: 2, highRunInningB: 1 },
          { setNumber: 3, breakSide: 'A', caromsA: 15, caromsB: 15, inningsA: 10, inningsB: 10, highRunA: 3, highRunB: 3, highRunInningA: 5, highRunInningB: 4 },
        ],
      })
      .expect(200);

    // 5) Verificar la tabla pública: suma exacta de puntos (3 / 2 / 1) y promedios agregados de sets
    const pub = await request(app.getHttpServer()).get(`/api/tournaments/${tid}`).expect(200);
    const rows = pub.body.phases[0].groups[0].standings as { playerId: number; points: number; setsWon: number; setsLost: number }[];
    expect(rows).toHaveLength(3);
    const totalPts = rows.reduce((sum, r) => sum + r.points, 0);
    // 2 partidas con ganador (3+1=4 cada una = 8) + 1 empate (2+2=4) = 12 puntos totales
    expect(totalPts).toBe(12);
  });
});
