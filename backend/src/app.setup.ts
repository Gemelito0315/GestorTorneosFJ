import {
  BadRequestException,
  ValidationError,
  ValidationPipe,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { ErrorCode } from './common/errors/error-codes.js';
import type { Env } from './config/env.validation.js';

/** Convierte "1", "true", "loopback", etc. al valor que espera Express. */
function parseTrustProxy(value: string): boolean | number | string {
  if (value === 'true') return true;
  if (value === 'false') return false;
  const n = Number(value);
  return Number.isInteger(n) ? n : value;
}

function flattenValidationErrors(errors: ValidationError[], parent = ''): string[] {
  return errors.flatMap((e) => {
    const path = parent ? `${parent}.${e.property}` : e.property;
    const own = Object.values(e.constraints ?? {});
    return [...own, ...flattenValidationErrors(e.children ?? [], path)];
  });
}

/**
 * Configuración común de la app (la usan main.ts y los tests e2e).
 */
export function configureApp(app: NestExpressApplication) {
  const config = app.get<ConfigService<Env, true>>(ConfigService);

  const trustProxy = config.get('TRUST_PROXY', { infer: true });
  if (trustProxy) app.set('trust proxy', parseTrustProxy(trustProxy));

  app.setGlobalPrefix('api');

  app.enableCors({
    origin: config
      .get('CORS_ORIGIN', { infer: true })
      .split(',')
      .map((o) => o.trim())
      .filter(Boolean),
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      exceptionFactory: (errors) =>
        new BadRequestException({
          code: ErrorCode.VALIDATION_ERROR,
          message: 'Datos inválidos',
          details: flattenValidationErrors(errors),
        }),
    }),
  );

  const isProduction = config.get('NODE_ENV', { infer: true }) === 'production';
  const swaggerEnabled =
    config.get('SWAGGER_ENABLED', { infer: true }) === 'true' || !isProduction;
  if (swaggerEnabled) {
    const document = SwaggerModule.createDocument(
      app,
      new DocumentBuilder()
        .setTitle('Billar – API de torneos de tres bandas')
        .setDescription(
          'Para probar rutas protegidas: haz login en POST /api/auth/login, copia el accessToken y pégalo en el botón **Authorize**.',
        )
        .setVersion('1.0')
        .addBearerAuth()
        .build(),
    );
    SwaggerModule.setup('api/docs', app, document, {
      swaggerOptions: { persistAuthorization: true },
    });
  }
}
