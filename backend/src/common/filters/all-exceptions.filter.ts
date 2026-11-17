import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { STATUS_CODES } from 'node:http';
import type { Request, Response } from 'express';
import { Prisma } from '../../generated/prisma/client.js';
import { ApiErrorBody, ErrorCode } from '../errors/error-codes.js';

const DEFAULT_CODES: Record<number, ErrorCode> = {
  400: ErrorCode.BAD_REQUEST,
  401: ErrorCode.UNAUTHORIZED,
  403: ErrorCode.FORBIDDEN,
  404: ErrorCode.NOT_FOUND,
  409: ErrorCode.CONFLICT,
  413: ErrorCode.FILE_TOO_LARGE,
  429: ErrorCode.TOO_MANY_REQUESTS,
};

const DEFAULT_MESSAGES: Record<number, string> = {
  400: 'Solicitud inválida',
  401: 'No autenticado',
  403: 'No tienes permiso para realizar esta acción',
  404: 'Recurso no encontrado',
  409: 'Conflicto con el estado actual del recurso',
  413: 'El archivo supera el tamaño máximo permitido (5 MB)',
  429: 'Demasiados intentos. Espera un momento e inténtalo de nuevo.',
  500: 'Error interno del servidor',
};

/**
 * Convierte cualquier error en una respuesta con el mismo formato:
 * { statusCode, error, code, message, details?, path, timestamp }
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Exceptions');

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const req = ctx.getRequest<Request>();
    const res = ctx.getResponse<Response>();

    const { statusCode, code, message, details } = this.normalize(exception);

    if (statusCode >= 500) {
      this.logger.error(
        `${req.method} ${req.originalUrl}`,
        exception instanceof Error ? exception.stack : String(exception),
      );
    }

    const body: ApiErrorBody = {
      statusCode,
      error: STATUS_CODES[statusCode] ?? 'Error',
      code,
      message,
      ...(details?.length ? { details } : {}),
      path: req.originalUrl,
      timestamp: new Date().toISOString(),
    };
    res.status(statusCode).json(body);
  }

  private normalize(exception: unknown): {
    statusCode: number;
    code: string;
    message: string;
    details?: string[];
  } {
    if (exception instanceof HttpException) {
      const statusCode = exception.getStatus();
      const response = exception.getResponse();
      const obj =
        typeof response === 'object' && response !== null
          ? (response as Record<string, unknown>)
          : {};

      let message: string | undefined;
      let details: string[] | undefined;
      if (Array.isArray(obj.details)) details = obj.details as string[];
      if (typeof obj.message === 'string') message = obj.message;
      else if (Array.isArray(obj.message)) details = obj.message as string[];

      // Los mensajes por defecto de Nest/throttler están en inglés: los sustituimos
      const isGeneric =
        !message ||
        message === exception.name ||
        message === STATUS_CODES[statusCode] ||
        statusCode === HttpStatus.TOO_MANY_REQUESTS ||
        statusCode === HttpStatus.PAYLOAD_TOO_LARGE; // mensaje de multer en inglés
      // Multer: campo de archivo inesperado
      if (message === 'Unexpected field') {
        message = 'La solicitud incluye un archivo en un campo no permitido';
      }
      if (isGeneric && DEFAULT_MESSAGES[statusCode]) {
        message = DEFAULT_MESSAGES[statusCode];
      }

      return {
        statusCode,
        code:
          typeof obj.code === 'string'
            ? obj.code
            : (DEFAULT_CODES[statusCode] ?? `HTTP_${statusCode}`),
        message: message ?? exception.message,
        details,
      };
    }

    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      switch (exception.code) {
        case 'P2002':
          return {
            statusCode: 409,
            code: ErrorCode.CONFLICT,
            message: 'Ya existe un registro con esos datos',
          };
        case 'P2025':
          return {
            statusCode: 404,
            code: ErrorCode.NOT_FOUND,
            message: DEFAULT_MESSAGES[404],
          };
        case 'P2003':
          return {
            statusCode: 409,
            code: ErrorCode.RELATED_RECORDS,
            message:
              'No se puede completar la operación porque hay registros relacionados',
          };
      }
    }

    return {
      statusCode: 500,
      code: ErrorCode.INTERNAL_ERROR,
      message: DEFAULT_MESSAGES[500],
    };
  }
}
