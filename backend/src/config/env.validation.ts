/**
 * Valida las variables de entorno al arrancar.
 * Si falta algo crítico, la app no arranca y muestra qué corregir.
 */
export interface Env {
  NODE_ENV: string;
  PORT: number;
  DATABASE_URL: string;
  JWT_SECRET: string;
  JWT_EXPIRES_IN: string;
  CORS_ORIGIN: string;
  SWAGGER_ENABLED?: string;
  TRUST_PROXY?: string;
  /** Solo con NODE_ENV=test: "true" vuelve a activar el límite de peticiones (desactivado en los tests). */
  THROTTLE_IN_TEST?: string;
  /** Proveedor de archivos: 'local' (disco) o 'r2' (Cloudflare R2). */
  STORAGE_PROVIDER: 'local' | 'r2';
  /** Carpeta donde LocalDiskStorage guarda los archivos (relativa a backend/). */
  UPLOADS_DIR: string;
  /** URL pública con la que se sirven esos archivos. */
  PUBLIC_UPLOADS_URL: string;
  /** Variables de Cloudflare R2 (obligatorias si STORAGE_PROVIDER=r2). */
  R2_ACCOUNT_ID?: string;
  R2_ENDPOINT?: string;
  R2_BUCKET?: string;
  R2_ACCESS_KEY_ID?: string;
  R2_SECRET_ACCESS_KEY?: string;
  R2_PUBLIC_URL?: string;
  /** Ranking de promedio general: mínimo de partidas con números (sin W.O. ni retiros). */
  RANKING_MIN_MATCHES: number;
  /** Lo mismo, cuando el ranking se filtra por un torneo (se juegan pocas partidas). */
  RANKING_MIN_MATCHES_TOURNAMENT: number;
}

const DURATION = /^\d+(ms|s|m|h|d)?$/;

export function validateEnv(raw: Record<string, unknown>): Env {
  const errors: string[] = [];
  const str = (key: string) =>
    typeof raw[key] === 'string' ? raw[key].trim() : undefined;

  const databaseUrl = str('DATABASE_URL');
  if (!databaseUrl) errors.push('DATABASE_URL es obligatoria');

  const jwtSecret = str('JWT_SECRET');
  if (!jwtSecret || jwtSecret.length < 32) {
    errors.push('JWT_SECRET es obligatoria y debe tener al menos 32 caracteres');
  }

  const jwtExpiresIn = str('JWT_EXPIRES_IN') ?? '8h';
  if (!DURATION.test(jwtExpiresIn)) {
    errors.push('JWT_EXPIRES_IN debe ser una duración como 30m, 8h o 1d');
  }

  const port = Number(str('PORT') ?? 3000);
  if (!Number.isInteger(port) || port <= 0) errors.push('PORT debe ser un número');

  const minMatches = (key: string, fallback: number) => {
    const n = Number(str(key) ?? fallback);
    if (!Number.isInteger(n) || n < 1) errors.push(`${key} debe ser un número entero mayor o igual a 1`);
    return n;
  };
  const rankingMin = minMatches('RANKING_MIN_MATCHES', 5);
  const rankingMinTournament = minMatches('RANKING_MIN_MATCHES_TOURNAMENT', 3);

  const storageProviderRaw = (str('STORAGE_PROVIDER') ?? 'local').toLowerCase();
  if (storageProviderRaw !== 'local' && storageProviderRaw !== 'r2') {
    errors.push('STORAGE_PROVIDER debe ser "local" o "r2"');
  }
  const storageProvider = storageProviderRaw === 'r2' ? 'r2' : 'local';

  const r2AccountId = str('R2_ACCOUNT_ID');
  const r2Endpoint = str('R2_ENDPOINT');
  const r2Bucket = str('R2_BUCKET');
  const r2AccessKeyId = str('R2_ACCESS_KEY_ID');
  const r2SecretAccessKey = str('R2_SECRET_ACCESS_KEY');
  const r2PublicUrl = str('R2_PUBLIC_URL');

  if (storageProvider === 'r2') {
    if (!r2AccountId && !r2Endpoint) errors.push('Con STORAGE_PROVIDER=r2 debes definir R2_ACCOUNT_ID o R2_ENDPOINT');
    if (!r2Bucket) errors.push('R2_BUCKET es obligatorio cuando STORAGE_PROVIDER=r2');
    if (!r2AccessKeyId) errors.push('R2_ACCESS_KEY_ID es obligatorio cuando STORAGE_PROVIDER=r2');
    if (!r2SecretAccessKey) errors.push('R2_SECRET_ACCESS_KEY es obligatorio cuando STORAGE_PROVIDER=r2');
    if (!r2PublicUrl) errors.push('R2_PUBLIC_URL es obligatorio cuando STORAGE_PROVIDER=r2');
  }

  if (errors.length) {
    throw new Error(
      `Configuración inválida en el .env:\n  - ${errors.join('\n  - ')}`,
    );
  }

  return {
    ...(raw as Record<string, string>),
    NODE_ENV: str('NODE_ENV') ?? 'development',
    PORT: port,
    DATABASE_URL: databaseUrl!,
    JWT_SECRET: jwtSecret!,
    JWT_EXPIRES_IN: jwtExpiresIn,
    CORS_ORIGIN: str('CORS_ORIGIN') ?? 'http://localhost:4200',
    SWAGGER_ENABLED: str('SWAGGER_ENABLED'),
    TRUST_PROXY: str('TRUST_PROXY'),
    THROTTLE_IN_TEST: str('THROTTLE_IN_TEST'),
    STORAGE_PROVIDER: storageProvider,
    UPLOADS_DIR: str('UPLOADS_DIR') ?? 'uploads',
    PUBLIC_UPLOADS_URL: (str('PUBLIC_UPLOADS_URL') ?? `http://localhost:${port}/uploads`).replace(/\/+$/, ''),
    R2_ACCOUNT_ID: r2AccountId,
    R2_ENDPOINT: r2Endpoint,
    R2_BUCKET: r2Bucket,
    R2_ACCESS_KEY_ID: r2AccessKeyId,
    R2_SECRET_ACCESS_KEY: r2SecretAccessKey,
    R2_PUBLIC_URL: r2PublicUrl?.replace(/\/+$/, ''),
    RANKING_MIN_MATCHES: rankingMin,
    RANKING_MIN_MATCHES_TOURNAMENT: rankingMinTournament,
  };
}
