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
  /** Carpeta donde LocalDiskStorage guarda los archivos (relativa a backend/). */
  UPLOADS_DIR: string;
  /** URL pública con la que se sirven esos archivos. */
  PUBLIC_UPLOADS_URL: string;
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
    UPLOADS_DIR: str('UPLOADS_DIR') ?? 'uploads',
    PUBLIC_UPLOADS_URL: (str('PUBLIC_UPLOADS_URL') ?? `http://localhost:${port}/uploads`).replace(/\/+$/, ''),
    RANKING_MIN_MATCHES: rankingMin,
    RANKING_MIN_MATCHES_TOURNAMENT: rankingMinTournament,
  };
}
