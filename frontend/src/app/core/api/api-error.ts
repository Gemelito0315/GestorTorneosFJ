import { HttpErrorResponse } from '@angular/common/http';
import type { ApiErrorBody } from './api.types';

/** Error listo para mostrar al usuario. */
export interface FriendlyError {
  message: string;
  details: string[];
  code?: string;
  status?: number;
}

/**
 * Mensajes amigables por código de error del backend.
 * Si un código no está aquí, se usa el `message` que manda la API (ya en español).
 */
const FRIENDLY_MESSAGES: Record<string, string> = {
  INVALID_CREDENTIALS: 'Correo o contraseña incorrectos.',
  USER_INACTIVE: 'Tu usuario está desactivado. Contacta con un administrador.',
  TOKEN_INVALID: 'Tu sesión expiró. Vuelve a iniciar sesión.',
  UNAUTHORIZED: 'Debes iniciar sesión para continuar.',
  FORBIDDEN: 'No tienes permiso para realizar esta acción.',
  PASSWORD_CHANGE_REQUIRED: 'Debes cambiar tu contraseña antes de continuar.',
  INVALID_CURRENT_PASSWORD: 'La contraseña actual no es correcta.',
  PASSWORD_REUSED: 'La nueva contraseña debe ser distinta de la actual.',
  EMAIL_IN_USE: 'Ya existe un usuario con ese correo.',
  TOO_MANY_REQUESTS: 'Demasiados intentos. Espera un minuto e inténtalo de nuevo.',
  VALIDATION_ERROR: 'Revisa los datos del formulario.',
  INTERNAL_ERROR: 'Algo salió mal en el servidor. Inténtalo de nuevo en unos minutos.',
  INVALID_IMAGE: 'El archivo no es una imagen válida. Usa una foto JPG, PNG o WEBP.',
  FILE_TOO_LARGE: 'La foto supera el tamaño máximo de 5 MB.',
  PLAYER_HAS_ACCOUNT: 'Este jugador ya tiene una cuenta.',
  PLAYER_WITHOUT_ACCOUNT: 'Este jugador no tiene cuenta. Créale una primero.',
  // PLAYER_HAS_HISTORY: se usa el mensaje del backend (incluye nombre y cuántas partidas tiene)
  // INVALID_STATE, PENDING_MATCHES, MATCHES_PLAYED, SEED_TAKEN, ALREADY_ENROLLED, INVALID_GROUPS:
  //   el backend ya explica el motivo concreto (estado, cuántas partidas faltan, quién tiene la siembra…)
  // FIXTURE_REQUIRED (publicar, sortear un turno, generar el cuadro) y los de turnos (SHIFT_REQUIRED,
  //   SHIFT_DRAWN, SHIFT_STARTED, SHIFT_HAS_PLAYERS, SHIFTS_PENDING, GROUP_NUMBERS_LOCKED): el backend
  //   nombra el turno y qué hacer
  HANDICAP_DISABLED: 'Este torneo no usa hándicap.',
  CATEGORY_REQUIRED: 'Este torneo usa hándicap: elige la categoría del jugador.',
  CATEGORY_LOCKED: 'Ese jugador ya jugó en este torneo: su categoría ya no se puede cambiar.',
  // CHECK_IN_LOCKED (ya jugó: no se marca ausente) y ALREADY_WITHDRAWN: el backend nombra al jugador y qué hacer
  INVALID_CONFIG: 'El formato del torneo tiene errores. Revisa los detalles.',
};

function isApiErrorBody(value: unknown): value is ApiErrorBody {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as ApiErrorBody).code === 'string' &&
    typeof (value as ApiErrorBody).message === 'string'
  );
}

/** Extrae el código de error de la API (o undefined si no es un error de la API). */
export function apiErrorCode(error: unknown): string | undefined {
  return error instanceof HttpErrorResponse && isApiErrorBody(error.error)
    ? error.error.code
    : undefined;
}

/** Convierte cualquier error (HTTP, red, JS) en un mensaje en español para la UI. */
export function toFriendlyError(error: unknown): FriendlyError {
  if (error instanceof HttpErrorResponse) {
    if (error.status === 0) {
      return {
        message: 'No se pudo conectar con el servidor. Revisa tu conexión e inténtalo de nuevo.',
        details: [],
        status: 0,
      };
    }
    if (isApiErrorBody(error.error)) {
      const body = error.error;
      return {
        message: FRIENDLY_MESSAGES[body.code] ?? body.message,
        details: body.details ?? [],
        code: body.code,
        status: error.status,
      };
    }
    return {
      message:
        error.status >= 500
          ? FRIENDLY_MESSAGES['INTERNAL_ERROR']
          : 'No se pudo completar la solicitud.',
      details: [],
      status: error.status,
    };
  }
  return { message: 'Ocurrió un error inesperado.', details: [] };
}
