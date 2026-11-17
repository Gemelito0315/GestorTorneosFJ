import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import type { Env } from '../config/env.validation.js';
import { StorageService } from './storage.service.js';

/** Ruta absoluta de la carpeta de archivos (UPLOADS_DIR, relativa a backend/). */
export function resolveUploadsDir(uploadsDir: string): string {
  return resolve(process.cwd(), uploadsDir);
}

/**
 * Guarda los archivos en el disco local y los sirve Express en /uploads (ver app.setup.ts).
 * ⚠️ En producción la carpeta debe ser un volumen persistente con copia de seguridad,
 * o migrar a S3/Cloudinary (ver "Pendientes antes de producción" en el README).
 */
@Injectable()
export class LocalDiskStorage extends StorageService {
  private readonly logger = new Logger(LocalDiskStorage.name);
  private readonly root: string;
  private readonly baseUrl: string;

  constructor(config: ConfigService<Env, true>) {
    super();
    this.root = resolveUploadsDir(config.get('UPLOADS_DIR', { infer: true }));
    this.baseUrl = config.get('PUBLIC_UPLOADS_URL', { infer: true });
  }

  async save(
    data: Buffer,
    { folder, extension }: { folder: string; extension: string },
  ): Promise<string> {
    // Nombre aleatorio: no se puede adivinar ni pisar otro archivo
    const key = `${folder}/${randomUUID()}.${extension}`;
    const path = this.pathFor(key);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, data);
    return key;
  }

  async delete(key: string): Promise<void> {
    try {
      await unlink(this.pathFor(key));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        this.logger.warn(`No se pudo borrar ${key}: ${String(error)}`);
      }
    }
  }

  publicUrl(key: string): string {
    return `${this.baseUrl}/${key}`;
  }

  /** Convierte una clave en ruta, impidiendo salir de la carpeta (p. ej. "../../.env"). */
  private pathFor(key: string): string {
    const path = resolve(this.root, key);
    const rel = relative(this.root, path);
    if (!rel || rel.startsWith('..') || isAbsolute(rel) || rel.split(sep).includes('..')) {
      throw new Error(`Clave de archivo inválida: ${key}`);
    }
    return path;
  }
}
