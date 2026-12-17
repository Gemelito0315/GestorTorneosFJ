import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.validation.js';
import { ImageService } from './image.service.js';
import { LocalDiskStorage } from './local-disk.storage.js';
import { R2Storage } from './r2.storage.js';
import { StorageService } from './storage.service.js';

/**
 * Selecciona LocalDiskStorage en desarrollo o R2Storage (Cloudflare R2) en producción
 * cuando STORAGE_PROVIDER=r2.
 */
@Global()
@Module({
  providers: [
    {
      provide: StorageService,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) =>
        config.get('STORAGE_PROVIDER', { infer: true }) === 'r2'
          ? new R2Storage(config)
          : new LocalDiskStorage(config),
    },
    ImageService,
  ],
  exports: [StorageService, ImageService],
})
export class StorageModule { }
