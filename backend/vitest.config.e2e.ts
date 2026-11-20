import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    // NODE_ENV=test desactiva el límite de peticiones (login 5/min) para correr la suite completa.
    // Desarrollo y producción no cambian (ver src/config/throttler.config.ts).
    env: { NODE_ENV: 'test' },
  },
});
