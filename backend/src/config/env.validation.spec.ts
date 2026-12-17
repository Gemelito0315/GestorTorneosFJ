import { describe, expect, it } from 'vitest';
import { validateEnv } from './env.validation.js';

const base = {
  DATABASE_URL: 'postgresql://billar:secret@localhost:5432/billar?schema=public',
  JWT_SECRET: 'a'.repeat(32),
  JWT_EXPIRES_IN: '8h',
  PORT: '3000',
};

describe('validateEnv (almacenamiento local y Cloudflare R2)', () => {
  it('usa almacenamiento local por defecto sin exigir variables de R2', () => {
    const env = validateEnv(base);
    expect(env.STORAGE_PROVIDER).toBe('local');
    expect(env.PUBLIC_UPLOADS_URL).toBe('http://localhost:3000/uploads');
  });

  it('rechaza STORAGE_PROVIDER=r2 cuando faltan credenciales o URL pública', () => {
    expect(() => validateEnv({ ...base, STORAGE_PROVIDER: 'r2' })).toThrow(/R2_BUCKET/);
  });

  it('acepta STORAGE_PROVIDER=r2 con todas las variables y quita barra final de R2_PUBLIC_URL', () => {
    const env = validateEnv({
      ...base,
      STORAGE_PROVIDER: 'r2',
      R2_ACCOUNT_ID: 'acc123',
      R2_BUCKET: 'billar-uploads',
      R2_ACCESS_KEY_ID: 'key123',
      R2_SECRET_ACCESS_KEY: 'secret123',
      R2_PUBLIC_URL: 'https://cdn.example.com/',
    });
    expect(env.STORAGE_PROVIDER).toBe('r2');
    expect(env.R2_PUBLIC_URL).toBe('https://cdn.example.com');
  });
});
