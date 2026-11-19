import { BadRequestException, UseInterceptors, applyDecorators } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes } from '@nestjs/swagger';
import { memoryStorage } from 'multer';
import { ErrorCode } from '../common/errors/error-codes.js';
import { MAX_IMAGE_BYTES } from './image.service.js';

/**
 * Subida de UNA imagen en memoria (campo `photo`, máx. 5 MB). El contenido real (formato, EXIF,
 * tamaño) lo valida después ImageService: este decorador solo limita lo que multer acepta.
 */
export const ImageUpload = (field = 'photo') =>
  applyDecorators(
    UseInterceptors(
      FileInterceptor(field, {
        storage: memoryStorage(),
        limits: { fileSize: MAX_IMAGE_BYTES, files: 1, fields: 10 },
      }),
    ),
    ApiConsumes('multipart/form-data'),
  );

/** Para endpoints donde la imagen es obligatoria: 400 INVALID_IMAGE si no llegó ningún archivo. */
export function requireImage(file: Express.Multer.File | undefined): Express.Multer.File {
  if (!file) {
    throw new BadRequestException({
      code: ErrorCode.INVALID_IMAGE,
      message: 'Debes seleccionar una imagen (JPG, PNG o WEBP).',
    });
  }
  return file;
}
