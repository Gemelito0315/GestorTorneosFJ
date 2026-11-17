/** Códigos de error estables que el frontend puede usar para decidir qué hacer. */
export const ErrorCode = {
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  BAD_REQUEST: 'BAD_REQUEST',
  UNAUTHORIZED: 'UNAUTHORIZED',
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  TOKEN_INVALID: 'TOKEN_INVALID',
  FORBIDDEN: 'FORBIDDEN',
  USER_INACTIVE: 'USER_INACTIVE',
  PASSWORD_CHANGE_REQUIRED: 'PASSWORD_CHANGE_REQUIRED',
  INVALID_CURRENT_PASSWORD: 'INVALID_CURRENT_PASSWORD',
  PASSWORD_REUSED: 'PASSWORD_REUSED',
  WEAK_PASSWORD: 'WEAK_PASSWORD',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',
  EMAIL_IN_USE: 'EMAIL_IN_USE',
  RELATED_RECORDS: 'RELATED_RECORDS',
  INVALID_IMAGE: 'INVALID_IMAGE',
  FILE_TOO_LARGE: 'FILE_TOO_LARGE',
  PLAYER_HAS_HISTORY: 'PLAYER_HAS_HISTORY',
  PLAYER_HAS_ACCOUNT: 'PLAYER_HAS_ACCOUNT',
  PLAYER_WITHOUT_ACCOUNT: 'PLAYER_WITHOUT_ACCOUNT',
  TOO_MANY_REQUESTS: 'TOO_MANY_REQUESTS',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
} as const;

export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

/** Forma del cuerpo de error que devuelve la API (ver AllExceptionsFilter). */
export interface ApiErrorBody {
  statusCode: number;
  error: string;
  code: string;
  message: string;
  details?: string[];
  path: string;
  timestamp: string;
}
