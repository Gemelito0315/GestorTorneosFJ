/**
 * e2e de imágenes del torneo contra la base real:
 *  - foto de la planilla: solo ADMIN/SUPER_ADMIN, privada (nunca en el detalle público), con
 *    auditoría, mismas validaciones de imagen y solo con el torneo EN_CURSO;
 *  - portada: solo SUPER_ADMIN y en un único endpoint (/admin/tournaments/:id/cover), pública,
 *    y el archivo se borra recién después de borrar el torneo.
 * Crea sus datos (prefijo "E2E Media") y los borra al terminar. Los tokens de ADMIN y PLAYER se
 * firman directamente (el login tiene un límite de 5 intentos por minuto).
 */
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import type { NestExpressApplication } from '@nestjs/platform-express';
import sharp from 'sharp';
import request from 'supertest';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import { normalizeText } from './../src/common/utils/text.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { TOURNAMENT_TEMPLATES } from './../src/tournaments/engine/templates.js';

describe('Planillas y portadas (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let superToken: string;
  let adminToken: string;
  let playerToken: string;
  let tournamentId: number;
  let matchId: number;
  const playerIds: number[] = [];
  const userIds: number[] = [];
  let png: Buffer;

  const http = () => request(app.getHttpServer());
  const as = (req: request.Test, token: string) => req.set('Authorization', `Bearer ${token}`);
  /** Ruta en disco de una URL pública de /uploads/. */
  const diskPath = (url: string) => resolve(process.cwd(), process.env.UPLOADS_DIR ?? 'uploads', url.split('/uploads/')[1]);
  const config = () => structuredClone(TOURNAMENT_TEMPLATES.find((t) => t.id === 'eliminacion-directa')!.config);

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    const jwt = app.get(JwtService);

    const login = await http()
      .post('/api/auth/login')
      .send({ email: process.env.SUPER_ADMIN_EMAIL, password: process.env.SUPER_ADMIN_PASSWORD })
      .expect(200);
    superToken = login.body.accessToken;

    await prisma.tournament.deleteMany({ where: { name: { startsWith: 'E2E Media' } } });
    await prisma.user.deleteMany({ where: { email: { startsWith: 'e2e-media-' } } });
    await prisma.player.deleteMany({ where: { name: { startsWith: 'E2E Media Jugador' } } });
    for (let i = 1; i <= 4; i++) {
      const name = `E2E Media Jugador ${i}`;
      const p = await prisma.player.create({ data: { name, nameNormalized: normalizeText(name), city: 'E2E', cityNormalized: 'e2e' } });
      playerIds.push(p.id);
    }
    const admin = await prisma.user.create({ data: { email: 'e2e-media-admin@example.com', passwordHash: 'x', role: 'ADMIN' } });
    const player = await prisma.user.create({ data: { email: 'e2e-media-jugador@example.com', passwordHash: 'x', role: 'PLAYER', playerId: playerIds[0] } });
    userIds.push(admin.id, player.id);
    adminToken = await jwt.signAsync({ sub: admin.id, role: 'ADMIN' });
    playerToken = await jwt.signAsync({ sub: player.id, role: 'PLAYER' });

    const created = await as(http().post('/api/tournaments'), superToken)
      .send({ name: 'E2E Media Copa', startDate: '2026-12-01', config: config() })
      .expect(201);
    tournamentId = created.body.id;
    for (const [i, playerId] of playerIds.entries()) {
      await as(http().post(`/api/tournaments/${tournamentId}/players`), superToken).send({ playerId, seed: i + 1 }).expect(201);
    }
    await as(http().post(`/api/tournaments/${tournamentId}/fixture`), superToken).expect(200);
    await as(http().patch(`/api/tournaments/${tournamentId}/status`), superToken).send({ status: 'PROGRAMADO' }).expect(200);
    const detail = (await as(http().get(`/api/admin/tournaments/${tournamentId}`), superToken).expect(200)).body;
    matchId = detail.phases[0].matches.find((m: { round: number }) => m.round === 1).id;

    png = await sharp({ create: { width: 1200, height: 900, channels: 3, background: '#1f7a70' } }).png().toBuffer();
  });

  afterAll(async () => {
    await prisma.tournament.deleteMany({ where: { name: { startsWith: 'E2E Media' } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.player.deleteMany({ where: { id: { in: playerIds } } });
    await app.close();
  });

  const uploadSheet = (token: string, file: Buffer = png, name = 'planilla.png') =>
    as(http().post(`/api/admin/matches/${matchId}/sheet-photo`), token).attach('photo', file, name);

  describe('foto de la planilla', () => {
    it('solo con el torneo EN_CURSO (policy de cargar resultados)', async () => {
      const early = await uploadSheet(adminToken).expect(409);
      expect(early.body.code).toBe('INVALID_STATE');
      await as(http().patch(`/api/tournaments/${tournamentId}/status`), superToken).send({ status: 'EN_CURSO' }).expect(200);
    });

    it('anónimo 401 y PLAYER 403', async () => {
      await http().post(`/api/admin/matches/${matchId}/sheet-photo`).attach('photo', png, 'p.png').expect(401);
      await uploadSheet(playerToken).expect(403);
      await as(http().delete(`/api/admin/matches/${matchId}/sheet-photo`), playerToken).expect(403);
    });

    it('valida la imagen real y que llegue un archivo', async () => {
      const fake = await uploadSheet(adminToken, Buffer.from('<?php no soy una imagen'), 'planilla.jpg').expect(400);
      expect(fake.body.code).toBe('INVALID_IMAGE');
      const missing = await as(http().post(`/api/admin/matches/${matchId}/sheet-photo`), adminToken).expect(400);
      expect(missing.body.code).toBe('INVALID_IMAGE');
    });

    it('ADMIN la sube: se ve en el panel (con auditoría) y NUNCA en el detalle público', async () => {
      const res = await uploadSheet(adminToken).expect(201);
      expect(res.body.sheetPhotoUrl).toMatch(/\/uploads\/matches\/.+\.webp$/);
      expect(existsSync(diskPath(res.body.sheetPhotoUrl))).toBe(true);

      const panel = (await as(http().get(`/api/admin/matches/${matchId}`), adminToken).expect(200)).body;
      expect(panel.match.result.sheetPhotoUrl).toBe(res.body.sheetPhotoUrl);
      expect(panel.logs[0]).toMatchObject({ action: 'FOTO' });
      const adminDetail = (await as(http().get(`/api/admin/tournaments/${tournamentId}`), adminToken).expect(200)).body;
      expect(JSON.stringify(adminDetail)).toContain(res.body.sheetPhotoUrl);

      const publicDetail = await http().get(`/api/tournaments/${tournamentId}`).expect(200);
      expect(publicDetail.text).not.toContain('sheetPhotoUrl');
      expect(publicDetail.text).not.toContain('/uploads/matches/');
    });

    it('reemplazar borra el archivo anterior; eliminar la quita del panel y del disco', async () => {
      const before = (await as(http().get(`/api/admin/matches/${matchId}`), adminToken)).body.match.result.sheetPhotoUrl;
      const replaced = await uploadSheet(adminToken).expect(201);
      expect(existsSync(diskPath(before))).toBe(false);
      await as(http().delete(`/api/admin/matches/${matchId}/sheet-photo`), adminToken).expect(200);
      expect(existsSync(diskPath(replaced.body.sheetPhotoUrl))).toBe(false);
      const panel = (await as(http().get(`/api/admin/matches/${matchId}`), adminToken)).body;
      expect(panel.match.result.sheetPhotoUrl).toBeNull();
    });
  });

  describe('portada del torneo', () => {
    const uploadCover = (token: string, id = tournamentId) =>
      as(http().post(`/api/admin/tournaments/${id}/cover`), token).attach('photo', png, 'portada.png');

    it('solo SUPER_ADMIN (ADMIN 403) y un único endpoint', async () => {
      await uploadCover(adminToken).expect(403);
      await as(http().delete(`/api/admin/tournaments/${tournamentId}/cover`), adminToken).expect(403);
      await as(http().post(`/api/tournaments/${tournamentId}/cover`), superToken).attach('photo', png, 'p.png').expect(404);
    });

    it('SUPER_ADMIN la sube; es pública en el detalle y en la lista; luego la elimina', async () => {
      const res = await uploadCover(superToken).expect(201);
      expect(res.body.coverPhotoUrl).toMatch(/\/uploads\/tournaments\/.+\.webp$/);
      const pub = (await http().get(`/api/tournaments/${tournamentId}`).expect(200)).body;
      expect(pub.coverPhotoUrl).toBe(res.body.coverPhotoUrl);
      const list = (await http().get('/api/tournaments?limit=50').expect(200)).body;
      expect(list.items.find((t: { id: number }) => t.id === tournamentId).coverPhotoUrl).toBe(res.body.coverPhotoUrl);

      await as(http().delete(`/api/admin/tournaments/${tournamentId}/cover`), superToken).expect(200);
      expect((await http().get(`/api/tournaments/${tournamentId}`)).body.coverPhotoUrl).toBeNull();
      expect(existsSync(diskPath(res.body.coverPhotoUrl))).toBe(false);
    });

    it('al borrar un torneo se borra su portada (después de borrar la fila)', async () => {
      const draft = await as(http().post('/api/tournaments'), superToken)
        .send({ name: 'E2E Media Borrador', startDate: '2026-12-01', config: config() })
        .expect(201);
      const cover = await uploadCover(superToken, draft.body.id).expect(201);
      expect(existsSync(diskPath(cover.body.coverPhotoUrl))).toBe(true);
      await as(http().delete(`/api/tournaments/${draft.body.id}`), superToken).expect(204);
      expect(existsSync(diskPath(cover.body.coverPhotoUrl))).toBe(false);
    });
  });
});
