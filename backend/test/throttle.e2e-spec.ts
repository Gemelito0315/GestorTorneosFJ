/**
 * El límite de inicios de sesión (5 por minuto por IP) está desactivado en la suite e2e (NODE_ENV=test),
 * pero el mecanismo sigue existiendo: con THROTTLE_IN_TEST=true este archivo lo vuelve a activar y
 * comprueba que el sexto intento recibe 429. Usa un correo que no existe (no toca ninguna cuenta).
 * Cada archivo e2e corre en su propio proceso, así que la variable no afecta a los demás.
 */
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';

describe('Límite de inicios de sesión (e2e)', () => {
  let app: NestExpressApplication;
  const previous = process.env.THROTTLE_IN_TEST;

  beforeAll(async () => {
    process.env.THROTTLE_IN_TEST = 'true';
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    if (previous === undefined) delete process.env.THROTTLE_IN_TEST;
    else process.env.THROTTLE_IN_TEST = previous;
    await app.close();
  });

  it('con THROTTLE_IN_TEST=true, el sexto intento en un minuto recibe 429', async () => {
    const attempt = () =>
      request(app.getHttpServer()).post('/api/auth/login').send({ email: 'nadie.throttle@example.com', password: 'incorrecta-123' });
    for (let i = 0; i < 5; i++) await attempt().expect(401);
    const blocked = await attempt().expect(429);
    expect(blocked.body.code).toBe('TOO_MANY_REQUESTS');
  });
});
