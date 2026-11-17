import { BadRequestException, Injectable } from '@nestjs/common';
import sharp from 'sharp';
import { ErrorCode } from '../common/errors/error-codes.js';

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB
const ALLOWED_FORMATS = new Set(['jpeg', 'png', 'webp']);
/** Límite de píxeles de entrada: evita "bombas" de imagen que agotan la memoria. */
const MAX_INPUT_PIXELS = 40_000_000; // ~40 megapíxeles
const AVATAR_MAX_SIZE = 800;

export interface ProcessedImage {
  data: Buffer;
  extension: 'webp';
  contentType: 'image/webp';
}

/** Valida y procesa imágenes subidas por los usuarios. */
@Injectable()
export class ImageService {
  /**
   * Foto de jugador:
   *  - valida el tipo REAL leyendo el contenido (no la extensión ni el Content-Type);
   *  - endereza según la orientación EXIF y ELIMINA los metadatos (p. ej. ubicación GPS);
   *  - redimensiona a máx. 800×800 (sin agrandar) y convierte a WEBP.
   */
  async processAvatar(input: Buffer): Promise<ProcessedImage> {
    if (input.length > MAX_IMAGE_BYTES) {
      throw new BadRequestException({
        code: ErrorCode.FILE_TOO_LARGE,
        message: 'La foto supera el tamaño máximo de 5 MB',
      });
    }

    let format: string | undefined;
    try {
      ({ format } = await sharp(input, { limitInputPixels: MAX_INPUT_PIXELS }).metadata());
    } catch {
      format = undefined;
    }
    if (!format || !ALLOWED_FORMATS.has(format)) {
      throw this.invalidImage();
    }

    try {
      const data = await sharp(input, { limitInputPixels: MAX_INPUT_PIXELS, failOn: 'error' })
        .rotate() // aplica la orientación EXIF (fotos de celular)
        .resize(AVATAR_MAX_SIZE, AVATAR_MAX_SIZE, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 82 })
        .toBuffer(); // sharp no copia metadatos a la salida salvo que se pida
      return { data, extension: 'webp', contentType: 'image/webp' };
    } catch {
      throw this.invalidImage();
    }
  }

  private invalidImage() {
    return new BadRequestException({
      code: ErrorCode.INVALID_IMAGE,
      message: 'El archivo no es una imagen válida. Usa una foto JPG, PNG o WEBP.',
    });
  }
}
