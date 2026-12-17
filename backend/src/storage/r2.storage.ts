import { DeleteObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import type { Env } from '../config/env.validation.js';
import { StorageService } from './storage.service.js';

/**
 * Almacenamiento de archivos en Cloudflare R2 (API compatible con S3).
 * Activo cuando STORAGE_PROVIDER=r2 en el entorno de producción.
 */
@Injectable()
export class R2Storage extends StorageService {
  private readonly logger = new Logger(R2Storage.name);
  private readonly client: S3Client;
  private readonly bucket: string;
  private readonly baseUrl: string;

  constructor(config: ConfigService<Env, true>) {
    super();
    const accountId = config.get('R2_ACCOUNT_ID', { infer: true });
    const endpoint = config.get('R2_ENDPOINT', { infer: true }) || `https://${accountId}.r2.cloudflarestorage.com`;

    this.bucket = config.get('R2_BUCKET', { infer: true })!;
    this.baseUrl = config.get('R2_PUBLIC_URL', { infer: true })!.replace(/\/+$/, '');
    this.client = new S3Client({
      region: 'auto',
      endpoint,
      credentials: {
        accessKeyId: config.get('R2_ACCESS_KEY_ID', { infer: true })!,
        secretAccessKey: config.get('R2_SECRET_ACCESS_KEY', { infer: true })!,
      },
    });
  }

  async save(
    data: Buffer,
    { folder, extension, contentType }: { folder: string; extension: string; contentType: string },
  ): Promise<string> {
    const key = `${folder}/${randomUUID()}.${extension}`;
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: data,
        ContentType: contentType,
        CacheControl: 'public, max-age=31536000, immutable',
      }),
    );
    return key;
  }

  async delete(key: string): Promise<void> {
    try {
      await this.client.send(
        new DeleteObjectCommand({
          Bucket: this.bucket,
          Key: key,
        }),
      );
    } catch (error) {
      this.logger.warn(`No se pudo borrar ${key} de R2: ${String(error)}`);
    }
  }

  publicUrl(key: string): string {
    return `${this.baseUrl}/${key}`;
  }
}
