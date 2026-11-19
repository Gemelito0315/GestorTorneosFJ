import { BadRequestException, Injectable } from '@nestjs/common';
import sharp from 'sharp';
import { ErrorCode } from '../common/errors/error-codes.js';

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB
const ALLOWED_FORMATS = new Set(['jpeg', 'png', 'webp']);
/** Límite de píxeles de entrada: evita "bombas" de imagen que agotan la memoria. */
const MAX_INPUT_PIXELS = 40_000_000; // ~40 megapíxeles

/** Tamaño máximo (sin agrandar) y calidad WEBP de cada tipo de imagen. */
const PROFILES = {
  /** Foto de jugador. */
  avatar: { width: 800, height: 800, quality: 82 },
  /** Planilla / acta / marcador: grande para que los números se lean. */
  sheet: { width: 1920, height: 1920, quality: 85 },
  /** Portada / afiche del torneo (banner). */
  cover: { width: 1400, height: 800, quality: 84 },
} as const;
type Profile = keyof typeof PROFILES;

export interface ProcessedImage {
  data: Buffer;
  extension: 'webp';
  contentType: 'image/webp';
}

/**
 * Valida y procesa imágenes subidas por los usuarios. Todas pasan por el mismo camino:
 *  - valida el tipo REAL leyendo el contenido (no la extensión ni el Content-Type): JPEG, PNG o WEBP;
 *  - máx. 5 MB y 40 megapíxeles;
 *  - endereza según la orientación EXIF y ELIMINA los metadatos (p. ej. ubicación GPS);
 *  - redimensiona dentro del tamaño del perfil (sin agrandar) y convierte a WEBP.
 */
@Injectable()
export class ImageService {
  /** Foto de jugador: máx. 800×800. */
  processAvatar(input: Buffer): Promise<ProcessedImage> {
    return this.process(input, 'avatar');
  }

  /** Foto de la planilla / acta / marcador de una partida: máx. 1920×1920. */
  processSheet(input: Buffer): Promise<ProcessedImage> {
    return this.process(input, 'sheet');
  }

  /** Portada / afiche del torneo: máx. 1400×800. */
  processCover(input: Buffer): Promise<ProcessedImage> {
    return this.process(input, 'cover');
  }

  private async process(input: Buffer, profile: Profile): Promise<ProcessedImage> {
    if (input.length > MAX_IMAGE_BYTES) {
      throw new BadRequestException({
        code: ErrorCode.FILE_TOO_LARGE,
        message: 'La imagen supera el tamaño máximo de 5 MB',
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

    const { width, height, quality } = PROFILES[profile];
    try {
      const data = await sharp(input, { limitInputPixels: MAX_INPUT_PIXELS, failOn: 'error' })
        .rotate() // aplica la orientación EXIF (fotos de celular)
        .resize(width, height, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality })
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
