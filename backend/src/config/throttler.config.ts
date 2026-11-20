import type { ThrottlerModuleOptions } from '@nestjs/throttler';
import type { Env } from './env.validation.js';

/** Límite general: 100 peticiones por minuto por IP (el login tiene uno más estricto, ver AuthController). */
export const DEFAULT_THROTTLER = { name: 'default', ttl: 60_000, limit: 100 } as const;

/**
 * Opciones del throttler según el entorno.
 *
 * - Desarrollo y producción: siempre activo (100/min por IP; login y cambio de contraseña 5/min).
 * - Tests (NODE_ENV=test, lo pone vitest.config.e2e.ts): desactivado, para que la suite e2e completa
 *   pueda iniciar sesión en cada archivo sin chocar con el límite de 5/min. Con THROTTLE_IN_TEST=true
 *   se vuelve a activar (p. ej. para probar el 429 a mano).
 *
 * THROTTLE_IN_TEST no tiene ningún efecto fuera de NODE_ENV=test: no hay forma de apagar el límite
 * en desarrollo ni en producción.
 */
export function throttlerOptions(env: Pick<Env, 'NODE_ENV' | 'THROTTLE_IN_TEST'>): ThrottlerModuleOptions {
  const skipAll = env.NODE_ENV === 'test' && env.THROTTLE_IN_TEST !== 'true';
  return {
    throttlers: [{ ...DEFAULT_THROTTLER }],
    ...(skipAll ? { skipIf: () => true } : {}),
  };
}
