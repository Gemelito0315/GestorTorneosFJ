import { defineConfig } from 'vitest/config';

/**
 * Configuración extra de Vitest que carga `ng test` (angular.json → test.options.runnerConfig).
 *
 * El primer test de cada archivo paga el arranque en frío (primer render del componente en jsdom).
 * Con la suite completa los archivos corren en paralelo y compiten por la CPU: ese primer test llega
 * a 3–5 s (p. ej. ResultPage, Ranking), justo en el límite por defecto de Vitest (5 s), y fallaba
 * por tiempo de vez en cuando. 15 s deja un margen de ~3× sin esconder un test realmente colgado.
 */
export default defineConfig({
  test: {
    testTimeout: 15_000,
    hookTimeout: 15_000,
  },
});
