/**
 * e2e del módulo de jugadores contra la base de datos real del docker-compose.
 * Crea sus propios datos (prefijo "E2E") y los borra al terminar.
 */
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import sharp from 'sharp';
import request from 'supertest';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

describe('Jugadores (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let token: string;
  const createdPlayerIds: number[] = [];
  let tournamentId: number | undefined;

  const http = () => request(app.getHttpServer());
  const auth = (req: request.Test) => req.set('Authorization', `Bearer ${token}`);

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
  });

  afterAll(async () => {
    if (tournamentId) await prisma.tournament.delete({ where: { id: tournamentId } });
    for (const id of createdPlayerIds) {
      // Por la API, para que también se borre la foto del disco
      await auth(http().delete(`/api/players/${id}`));
    }
    await app.close();
  });

  it('crea un jugador con foto y cuenta; la foto se sirve públicamente como WEBP', async () => {
    const png = await sharp({ create: { width: 900, height: 900, channels: 3, background: '#2a9d8f' } })
      .png()
      .toBuffer();

    const res = await auth(http().post('/api/players'))
      .field('name', 'E2E José Pérez')
      .field('city', 'E2E Bogotá')
      .field('email', 'e2e.jose@example.com')
      .attach('photo', png, { filename: 'foto.png', contentType: 'image/png' })
      .expect(201);

    createdPlayerIds.push(res.body.player.id);
    expect(res.body.temporaryPassword).toEqual(expect.any(String));
    expect(res.body.player.account).toMatchObject({ email: 'e2e.jose@example.com', mustChangePassword: true });

    const photoPath = new URL(res.body.player.photoUrl).pathname;
    const photo = await http().get(photoPath).expect(200);
    expect(photo.headers['content-type']).toContain('image/webp');
  });

  it('rechaza un archivo falso con extensión .jpg', async () => {
    const res = await auth(http().post('/api/players'))
      .field('name', 'E2E Falso')
      .field('city', 'Cali')
      .attach('photo', Buffer.from('no soy una imagen'), { filename: 'foto.jpg', contentType: 'image/jpeg' })
      .expect(400);
    expect(res.body.code).toBe('INVALID_IMAGE');
  });

  it('unifica la ciudad: "e2e bogota" se guarda como "E2E Bogotá"', async () => {
    const res = await auth(http().post('/api/players'))
      .field('name', 'E2E Ana Gómez')
      .field('city', 'e2e bogota')
      .expect(201);
    createdPlayerIds.push(res.body.player.id);
    expect(res.body.player.city).toBe('E2E Bogotá');
    expect(res.body.temporaryPassword).toBeUndefined();
  });

  it('búsqueda pública sin tildes ni mayúsculas: "e2e JOSE perez" encuentra a "E2E José Pérez"', async () => {
    const res = await http().get('/api/players').query({ search: 'e2e JOSE perez' }).expect(200);
    expect(res.body.items.map((p: { name: string }) => p.name)).toContain('E2E José Pérez');
  });

  it('filtro por ciudad sin tildes', async () => {
    const res = await http().get('/api/players').query({ city: 'E2E BOGOTA' }).expect(200);
    expect(res.body.total).toBe(2);
  });

  it('lo público NUNCA expone email ni cuenta', async () => {
    const [id] = createdPlayerIds;
    const profile = await http().get(`/api/players/${id}`).expect(200);
    const list = await http().get('/api/players').query({ search: 'e2e jose' }).expect(200);

    expect(Object.keys(profile.body).sort()).toEqual(['category', 'city', 'id', 'name', 'photoUrl']);
    const raw = JSON.stringify([profile.body, list.body]);
    expect(raw).not.toContain('e2e.jose@example.com');
    expect(raw).not.toContain('account');
  });

  it('el listado del panel sí incluye la cuenta', async () => {
    const res = await auth(http().get('/api/admin/players')).query({ search: 'e2e jose' }).expect(200);
    expect(res.body.items[0].account.email).toBe('e2e.jose@example.com');
  });

  it('no se puede borrar un jugador con historial (409 PLAYER_HAS_HISTORY)', async () => {
    const [playerId] = createdPlayerIds;
    const tournament = await prisma.tournament.create({
      data: {
        name: 'E2E Torneo',
        startDate: new Date(),
        config: {},
        players: { create: { playerId } },
        phases: {
          create: { name: 'Final', type: 'ELIMINACION', order: 1, settings: {}, matches: { create: { playerAId: playerId } } },
        },
      },
    });
    tournamentId = tournament.id;

    const res = await auth(http().delete(`/api/players/${playerId}`)).expect(409);
    expect(res.body.code).toBe('PLAYER_HAS_HISTORY');
    expect(res.body.message).toContain('E2E José Pérez');
  });

  it('un visitante no puede crear jugadores', async () => {
    await http().post('/api/players').field('name', 'X').field('city', 'Y').expect(401);
  });
});
