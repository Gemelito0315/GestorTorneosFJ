import { Global, Module } from '@nestjs/common';
import { ImageService } from './image.service.js';
import { LocalDiskStorage } from './local-disk.storage.js';
import { StorageService } from './storage.service.js';

/**
 * Para cambiar a S3/Cloudinary: crea otra clase que extienda StorageService
 * y cámbiala aquí en `useClass`. Nada más en la app necesita cambiar.
 */
@Global()
@Module({
  providers: [{ provide: StorageService, useClass: LocalDiskStorage }, ImageService],
  exports: [StorageService, ImageService],
})
export class StorageModule {}
