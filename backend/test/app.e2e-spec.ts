/**
 * Tests e2e: levantan la app completa contra la base de datos del docker-compose.
 * Requisitos: `docker compose up -d` y `npm run db:seed` (usa SUPER_ADMIN_* del .env).
 */
import { Test, TestingModule } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';

describe('API (e2e)', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /api/health es pública', () =>
    request(app.getHttpServer())
      .get('/api/health')
      .expect(200)
      .expect({ status: 'ok', database: 'up' }));

  it('GET /api/auth/me sin token → 401 con el formato de error estándar', async () => {
    const res = await request(app.getHttpServer()).get('/api/auth/me').expect(401);
    expect(res.body).toMatchObject({
      statusCode: 401,
      error: 'Unauthorized',
      code: 'UNAUTHORIZED',
      path: '/api/auth/me',
    });
    expect(res.body.timestamp).toEqual(expect.any(String));
  });

  it('POST /api/auth/login con datos inválidos → 400 VALIDATION_ERROR con detalles', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'no-es-un-email', extra: 1 })
      .expect(400);
    expect(res.body.code).toBe('VALIDATION_ERROR');
    expect(res.body.details.length).toBeGreaterThan(0);
  });

  it('login del SUPER_ADMIN → token que sirve para /me y /admins', async () => {
    const login = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({
        email: process.env.SUPER_ADMIN_EMAIL,
        password: process.env.SUPER_ADMIN_PASSWORD,
      })
      .expect(200);
    const token = login.body.accessToken as string;
    expect(login.body.user.role).toBe('SUPER_ADMIN');

    await request(app.getHttpServer())
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    await request(app.getHttpServer())
      .get('/api/admins')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
  });
});
