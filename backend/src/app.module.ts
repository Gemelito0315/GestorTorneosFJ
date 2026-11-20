import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AuthModule } from './auth/auth.module.js';
import { JwtAuthGuard } from './auth/guards/jwt-auth.guard.js';
import { RolesGuard } from './auth/guards/roles.guard.js';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter.js';
import { type Env, validateEnv } from './config/env.validation.js';
import { throttlerOptions } from './config/throttler.config.js';
import { HealthController } from './health/health.controller.js';
import { MatchesModule } from './matches/matches.module.js';
import { PlayersModule } from './players/players.module.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { StatsModule } from './stats/stats.module.js';
import { StorageModule } from './storage/storage.module.js';
import { TournamentsModule } from './tournaments/tournaments.module.js';
import { UsersModule } from './users/users.module.js';

@Module({
  imports: [
    // Lee backend/.env (si existe) y luego el .env de la raíz del monorepo
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env', '../.env'],
      validate: validateEnv,
    }),
    // Límite general: 100 peticiones por minuto por IP (el login tiene uno más estricto).
    // Solo con NODE_ENV=test (suite e2e) se desactiva; ver config/throttler.config.ts
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) =>
        throttlerOptions({
          NODE_ENV: config.get('NODE_ENV', { infer: true }),
          THROTTLE_IN_TEST: config.get('THROTTLE_IN_TEST', { infer: true }),
        }),
    }),
    PrismaModule,
    StorageModule,
    AuthModule,
    UsersModule,
    PlayersModule,
    TournamentsModule,
    MatchesModule,
    StatsModule,
  ],
  controllers: [HealthController],
  providers: [
    // Guards globales, en este orden: límite de peticiones → JWT → roles
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class AppModule {}
