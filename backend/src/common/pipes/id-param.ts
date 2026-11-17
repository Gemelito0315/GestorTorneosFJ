import { BadRequestException, Param, ParseIntPipe } from '@nestjs/common';
import { ErrorCode } from '../errors/error-codes.js';

/** `@IdParam() id: number` → valida que :id sea un entero, con error en español. */
export const IdParam = (name = 'id') =>
  Param(
    name,
    new ParseIntPipe({
      exceptionFactory: () =>
        new BadRequestException({
          code: ErrorCode.VALIDATION_ERROR,
          message: `El parámetro "${name}" debe ser un número`,
        }),
    }),
  );
