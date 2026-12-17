/**
 * e2e de torneos contra la base real: formato, inscripciones, fixture, estados y vista pública.
 * Crea sus datos (prefijo "E2E Torneo") y los borra al terminar.
 */
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import { normalizeText } from './../src/common/utils/text.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { TOURNAMENT_TEMPLATES } from './../src/tournaments/engine/templates.js';

describe('Torneos (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let token: string;
  let tournamentId: number;
  const playerIds: number[] = [];

  const http = () => request(app.getHttpServer());
  const auth = (req: request.Test) => req.set('Authorization', `Bearer ${token}`);
  const config = structuredClone(TOURNAMENT_TEMPLATES.find((t) => t.id === 'grupos-eliminacion')!.config);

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

    for (let i = 1; i <= 16; i++) {
      const name = `E2E Torneo Jugador ${i}`;
      const p = await prisma.player.create({
        data: { name, nameNormalized: normalizeText(name), city: 'E2E', cityNormalized: 'e2e' },
      });
      playerIds.push(p.id);
    }
  });

  afterAll(async () => {
    await prisma.tournament.deleteMany({ where: { name: { startsWith: 'E2E Torneo' } } });
    await prisma.player.deleteMany({ where: { id: { in: playerIds } } });
    await app.close();
  });

  it('plantillas y validación con resumen', async () => {
    const templates = await auth(http().get('/api/tournaments/templates')).expect(200);
    expect(templates.body.map((t: { id: string }) => t.id)).toContain('grupos-eliminacion');

    const ok = await auth(http().post('/api/tournaments/validate-config')).send({ config, playerCount: 16 }).expect(200);
    expect(ok.body.valid).toBe(true);
    expect(ok.body.summary.totalMatches).toBe(31);

    // Con pocos jugadores el formato sigue siendo válido (se puede crear sin inscritos): solo advierte
    const few = await auth(http().post('/api/tournaments/validate-config')).send({ config, playerCount: 2 }).expect(200);
    expect(few.body.valid).toBe(true);
    expect(few.body.warnings.some((w: { deferred?: boolean }) => w.deferred)).toBe(true);

    const bad = await auth(http().post('/api/tournaments/validate-config'))
      .send({ config: { ...config, phases: [config.phases[0], { ...config.phases[1], entrants: 16 }] } })
      .expect(200);
    expect(bad.body.valid).toBe(false);
    expect(bad.body.errors[0].message).toContain('Deben coincidir');
  });

  it('rechaza formatos con forma inválida (DTO) y con incoherencias', async () => {
    const shape = await auth(http().post('/api/tournaments'))
      .send({ name: 'E2E Torneo malo', startDate: '2026-12-01', config: { version: 1, rules: config.rules, phases: [{ type: 'NADA', name: 'x' }] } })
      .expect(400);
    expect(shape.body.code).toBe('VALIDATION_ERROR');

    const incoherent = await auth(http().post('/api/tournaments'))
      .send({ name: 'E2E Torneo malo', startDate: '2026-12-01', config: { ...config, phases: [{ ...config.phases[0], qualifiersPerGroup: 3 }, config.phases[1]] } })
      .expect(400);
    expect(incoherent.body.code).toBe('INVALID_CONFIG');
  });

  it('crea en BORRADOR, inscribe 16 con siembra y genera el fixture', async () => {
    const created = await auth(http().post('/api/tournaments'))
      .send({ name: 'E2E Torneo Copa', startDate: '2026-12-01', endDate: '2026-12-05', venue: 'Club E2E', config })
      .expect(201);
    tournamentId = created.body.id;
    expect(created.body.status).toBe('BORRADOR');

    for (const [i, playerId] of playerIds.entries()) {
      await auth(http().post(`/api/tournaments/${tournamentId}/players`)).send({ playerId, seed: i < 4 ? i + 1 : null }).expect(201);
    }
    const dup = await auth(http().post(`/api/tournaments/${tournamentId}/players`)).send({ playerId: playerIds[0] }).expect(409);
    expect(dup.body.code).toBe('ALREADY_ENROLLED');

    const generated = await auth(http().post(`/api/tournaments/${tournamentId}/fixture`)).expect(200);
    const [groups, knockout] = generated.body.phases;
    expect(groups.groups).toHaveLength(4);
    expect(groups.matches).toHaveLength(24);
    expect(knockout.matches).toHaveLength(7);
    expect(knockout.matches[0].a.label).toBe('1º Grupo A');
    expect(knockout.rounds.map((r: { name: string }) => r.name)).toEqual(['Cuartos de final', 'Semifinal', 'Final']);
    // Los cabezas de serie 1-4 quedan en grupos distintos
    const seedsPerGroup = groups.groups.map((g: { players: { seed: number | null }[] }) => g.players.filter((p) => p.seed !== null).length);
    expect(seedsPerGroup).toEqual([1, 1, 1, 1]);
  });

  it('inscribir con fixture en BORRADOR lo descarta', async () => {
    const extra = await prisma.player.create({ data: { name: 'E2E Torneo Extra', nameNormalized: 'e2e torneo extra', city: 'E2E', cityNormalized: 'e2e' } });
    playerIds.push(extra.id);
    const res = await auth(http().post(`/api/tournaments/${tournamentId}/players`)).send({ playerId: extra.id }).expect(201);
    expect(res.body.fixtureDiscarded).toBe(true);
    await auth(http().delete(`/api/tournaments/${tournamentId}/players/${res.body.enrollment.id}`)).expect(200);
    await auth(http().post(`/api/tournaments/${tournamentId}/fixture`)).expect(200);
  });

  it('un borrador no es público', async () => {
    await http().get(`/api/tournaments/${tournamentId}`).expect(404);
    const list = await http().get('/api/tournaments').expect(200);
    expect(list.body.items.map((t: { id: number }) => t.id)).not.toContain(tournamentId);
  });

  it('publicar → PROGRAMADO: formato e inscripciones bloqueados; mover jugadores sí', async () => {
    await auth(http().patch(`/api/tournaments/${tournamentId}/status`)).send({ status: 'PROGRAMADO' }).expect(200);

    const pub = await http().get(`/api/tournaments/${tournamentId}`).expect(200);
    expect(pub.body.status).toBe('PROGRAMADO');
    expect(JSON.stringify(pub.body)).not.toMatch(/email|passwordHash/);

    const cfg = await auth(http().patch(`/api/tournaments/${tournamentId}`)).send({ config }).expect(409);
    expect(cfg.body.code).toBe('INVALID_STATE');
    const enroll = await auth(http().post(`/api/tournaments/${tournamentId}/players`)).send({ playerId: playerIds[0] }).expect(409);
    expect(enroll.body.message).toContain('cambiar las inscripciones');

    // Intercambiar dos jugadores de grupos distintos regenera las partidas de grupos
    const [groupA, groupB] = pub.body.phases[0].groups;
    const swapped = await auth(http().post(`/api/tournaments/${tournamentId}/groups/swap`))
      .send({ enrollmentIdA: groupA.players[1].enrollmentId, enrollmentIdB: groupB.players[1].enrollmentId })
      .expect(200);
    const newA = swapped.body.phases[0].groups[0].players.map((p: { enrollmentId: number }) => p.enrollmentId);
    expect(newA).toContain(groupB.players[1].enrollmentId);
    expect(swapped.body.phases[0].matches).toHaveLength(24);

    // Mover dejaría un grupo de 3 y otro de 5: válido (mínimo 3)
    await auth(http().post(`/api/tournaments/${tournamentId}/groups/move`))
      .send({ enrollmentId: groupA.players[2].enrollmentId, toGroupId: groupB.id })
      .expect(200);
  });

  it('EN_CURSO → FINALIZADO exige todas las partidas terminadas', async () => {
    await auth(http().patch(`/api/tournaments/${tournamentId}/status`)).send({ status: 'EN_CURSO' }).expect(200);
    const res = await auth(http().patch(`/api/tournaments/${tournamentId}/status`)).send({ status: 'FINALIZADO' }).expect(409);
    expect(res.body.code).toBe('PENDING_MATCHES');
    expect(res.body.message).toMatch(/faltan \d+ partidas por terminar/);

    const regen = await auth(http().post(`/api/tournaments/${tournamentId}/fixture`)).expect(409);
    expect(regen.body.code).toBe('INVALID_STATE');
    // Un ADMIN no puede eliminar torneos
    const detail = await auth(http().get(`/api/admin/tournaments/${tournamentId}`)).expect(200);
    expect(detail.body.allowedActions.delete).toBe(true);
  });

  it('permisos: un ADMIN inscribe pero no crea torneos, ni genera fixture, ni cambia estados', async () => {
    const email = 'e2e.torneo.admin@example.com';
    await prisma.user.create({
      data: { email, role: 'ADMIN', passwordHash: await bcrypt.hash('AdminE2E2026x', 4), mustChangePassword: false },
    });
    try {
      const login = await http().post('/api/auth/login').send({ email, password: 'AdminE2E2026x' }).expect(200);
      const asAdmin = (req: request.Test) => req.set('Authorization', `Bearer ${login.body.accessToken}`);

      await asAdmin(http().post('/api/tournaments')).send({ name: 'E2E Torneo admin', startDate: '2026-12-01', config }).expect(403);
      await asAdmin(http().post(`/api/tournaments/${tournamentId}/fixture`)).expect(403);
      await asAdmin(http().patch(`/api/tournaments/${tournamentId}/status`)).send({ status: 'FINALIZADO' }).expect(403);
      // Inscribir sí es de su rol, pero el torneo está EN_CURSO → 409 por estado
      const enroll = await asAdmin(http().post(`/api/tournaments/${tournamentId}/players`)).send({ playerId: playerIds[0] }).expect(409);
      expect(enroll.body.code).toBe('INVALID_STATE');
      // Y ve los torneos en el panel (incluidos borradores)
      await asAdmin(http().get(`/api/admin/tournaments/${tournamentId}`)).expect(200);
    } finally {
      await prisma.user.delete({ where: { email } });
    }
    // Sin sesión: 401
    await http().post('/api/tournaments').send({}).expect(401);
    const list = await http().get('/api/tournaments').query({ status: 'EN_CURSO' }).expect(200);
    expect(list.body.items.map((t: { id: number }) => t.id)).toContain(tournamentId);
  });

  it('SUPER_ADMIN puede eliminar por completo un torneo EN_CURSO (con inscripciones, fases y partidas)', async () => {
    await auth(http().delete(`/api/tournaments/${tournamentId}`)).expect(204);
    await http().get(`/api/tournaments/${tournamentId}`).expect(404);
    await auth(http().get(`/api/admin/tournaments/${tournamentId}`)).expect(404);
  });
});
