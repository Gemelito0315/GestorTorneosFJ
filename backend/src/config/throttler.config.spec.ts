import type { ExecutionContext } from '@nestjs/common';
import { throttlerOptions } from './throttler.config.js';

const skip = (env: { NODE_ENV: string; THROTTLE_IN_TEST?: string }) => {
  const options = throttlerOptions(env);
  return !Array.isArray(options) && options.skipIf ? options.skipIf({} as ExecutionContext) : false;
};

describe('throttler según el entorno', () => {
  it('desarrollo y producción: siempre activo (THROTTLE_IN_TEST no cambia nada)', () => {
    expect(skip({ NODE_ENV: 'development' })).toBe(false);
    expect(skip({ NODE_ENV: 'production' })).toBe(false);
    expect(skip({ NODE_ENV: 'production', THROTTLE_IN_TEST: 'false' })).toBe(false);
    expect(skip({ NODE_ENV: 'development', THROTTLE_IN_TEST: 'false' })).toBe(false);
  });

  it('tests: desactivado, salvo THROTTLE_IN_TEST=true', () => {
    expect(skip({ NODE_ENV: 'test' })).toBe(true);
    expect(skip({ NODE_ENV: 'test', THROTTLE_IN_TEST: 'true' })).toBe(false);
  });

  it('el límite general sigue siendo 100 por minuto', () => {
    const options = throttlerOptions({ NODE_ENV: 'production' });
    expect(Array.isArray(options) ? options : options.throttlers).toEqual([{ name: 'default', ttl: 60_000, limit: 100 }]);
  });
});
