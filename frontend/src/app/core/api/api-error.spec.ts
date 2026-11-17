import { HttpErrorResponse } from '@angular/common/http';
import { apiErrorCode, toFriendlyError } from './api-error';

const apiError = (status: number, code: string, message = 'Mensaje del backend', details?: string[]) =>
  new HttpErrorResponse({
    status,
    error: { statusCode: status, error: 'x', code, message, details, path: '/api/x', timestamp: '' },
  });

describe('toFriendlyError', () => {
  it('traduce códigos conocidos a mensajes amigables', () => {
    expect(toFriendlyError(apiError(401, 'INVALID_CREDENTIALS')).message).toBe(
      'Correo o contraseña incorrectos.',
    );
    expect(toFriendlyError(apiError(429, 'TOO_MANY_REQUESTS')).message).toContain('Espera un minuto');
  });

  it('usa el mensaje del backend si el código no está en la lista', () => {
    const result = toFriendlyError(apiError(404, 'ALGO_NUEVO', 'No existe el torneo'));
    expect(result).toMatchObject({ message: 'No existe el torneo', code: 'ALGO_NUEVO', status: 404 });
  });

  it('incluye los detalles de validación', () => {
    const result = toFriendlyError(apiError(400, 'VALIDATION_ERROR', 'Datos inválidos', ['email debe ser un correo válido']));
    expect(result.message).toBe('Revisa los datos del formulario.');
    expect(result.details).toEqual(['email debe ser un correo válido']);
  });

  it('detecta que no hay conexión con el servidor (status 0)', () => {
    const result = toFriendlyError(new HttpErrorResponse({ status: 0 }));
    expect(result.message).toContain('No se pudo conectar');
  });

  it('da un mensaje genérico para errores 5xx sin formato de la API', () => {
    const result = toFriendlyError(new HttpErrorResponse({ status: 502, error: 'Bad Gateway' }));
    expect(result.message).toContain('servidor');
  });

  it('maneja errores que no son HTTP', () => {
    expect(toFriendlyError(new Error('boom')).message).toBe('Ocurrió un error inesperado.');
  });

  it('apiErrorCode extrae el código solo de errores de la API', () => {
    expect(apiErrorCode(apiError(403, 'PASSWORD_CHANGE_REQUIRED'))).toBe('PASSWORD_CHANGE_REQUIRED');
    expect(apiErrorCode(new HttpErrorResponse({ status: 500 }))).toBeUndefined();
    expect(apiErrorCode('texto')).toBeUndefined();
  });
});
