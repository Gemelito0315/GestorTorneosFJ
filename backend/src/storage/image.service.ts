import { BadRequestException, Injectable } from '@nestjs/common';
import sharp from 'sharp';
import { ErrorCode } from '../common/errors/error-codes.js';

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB
const ALLOWED_FORMATS = new Set(['jpeg', 'png', 'webp']);
/** Límite de píxeles de entrada: evita "bombas" de imagen que agotan la memoria. */
const MAX_INPUT_PIXELS = 40_000_000; // ~40 megapíxeles
const AVATAR_MAX_SIZE = 800;
const SHEET_MAX_SIZE = 1920;
const COVER_MAX_WIDTH = 1400;
const COVER_MAX_HEIGHT = 800;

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

  /**
   * Foto de planilla / acta / marcador de partida:
   *  - valida tipo real (JPEG, PNG, WEBP), máx. 5 MB;
   *  - endereza según EXIF y elimina metadatos privados;
   *  - redimensiona a máx. 1920×1920 para preservar legibilidad de números;
   *  - comprime a WEBP con buena calidad (85).
   */
  async processSheet(input: Buffer): Promise<ProcessedImage> {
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
        .rotate()
        .resize(SHEET_MAX_SIZE, SHEET_MAX_SIZE, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 85 })
        .toBuffer();
      return { data, extension: 'webp', contentType: 'image/webp' };
    } catch {
      throw this.invalidImage();
    }
  }

  /**
   * Foto de portada / afiche de torneo:
   *  - valida tipo real (JPEG, PNG, WEBP), máx. 5 MB;
   *  - endereza según EXIF y elimina metadatos privados;
   *  - redimensiona a máx. 1400×800 (banner/afiche) y convierte a WEBP (calidad 84).
   */
  async processCover(input: Buffer): Promise<ProcessedImage> {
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

    try {
      const data = await sharp(input, { limitInputPixels: MAX_INPUT_PIXELS, failOn: 'error' })
        .rotate()
        .resize(COVER_MAX_WIDTH, COVER_MAX_HEIGHT, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 84 })
        .toBuffer();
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
