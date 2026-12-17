import { config } from 'dotenv';
import { defineConfig, env } from 'prisma/config';

// Prisma 7 no carga el .env automáticamente.
// Primero busca backend/.env (opcional) y luego el .env de la raíz del monorepo.
config({ path: ['.env', '../.env'], quiet: true });

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
  datasource: {
    // En Neon las migraciones deben usar la conexión directa (unpooled) si está definida.
    url: process.env['DATABASE_URL_UNPOOLED']?.trim() || env('DATABASE_URL'),
  },
});
