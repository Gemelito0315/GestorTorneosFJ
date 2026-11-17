import { BadRequestException } from '@nestjs/common';
import sharp from 'sharp';
import { ImageService, MAX_IMAGE_BYTES } from './image.service.js';

const errorCode = async (promise: Promise<unknown>) => {
  const error = await promise.catch((e: unknown) => e);
  expect(error).toBeInstanceOf(BadRequestException);
  return (error as BadRequestException).getResponse() as { code: string };
};

describe('ImageService.processAvatar', () => {
  const service = new ImageService();

  it('acepta un PNG real y lo convierte a WEBP de máximo 800×800', async () => {
    const png = await sharp({
      create: { width: 1600, height: 1200, channels: 3, background: '#d62828' },
    })
      .png()
      .toBuffer();

    const result = await service.processAvatar(png);
    const meta = await sharp(result.data).metadata();
    expect(result.contentType).toBe('image/webp');
    expect(meta.format).toBe('webp');
    expect(meta.width).toBe(800);
    expect(meta.height).toBe(600);
  });

  it('no agranda imágenes pequeñas', async () => {
    const jpg = await sharp({ create: { width: 200, height: 200, channels: 3, background: '#fff' } })
      .jpeg()
      .toBuffer();
    const meta = await sharp((await service.processAvatar(jpg)).data).metadata();
    expect(meta.width).toBe(200);
  });

  it('elimina los metadatos EXIF (p. ej. ubicación GPS)', async () => {
    const withExif = await sharp({ create: { width: 100, height: 100, channels: 3, background: '#000' } })
      .jpeg()
      .withExif({ IFD0: { Copyright: 'dato privado' } })
      .toBuffer();
    expect((await sharp(withExif).metadata()).exif).toBeDefined();

    const meta = await sharp((await service.processAvatar(withExif)).data).metadata();
    expect(meta.exif).toBeUndefined();
  });

  it('rechaza un archivo que NO es imagen aunque se llame foto.jpg', async () => {
    const fake = Buffer.from('<?php echo "hola"; ?> esto no es una imagen');
    expect((await errorCode(service.processAvatar(fake))).code).toBe('INVALID_IMAGE');
  });

  it('rechaza formatos no permitidos (GIF)', async () => {
    const gif = await sharp({ create: { width: 10, height: 10, channels: 3, background: '#000' } })
      .gif()
      .toBuffer();
    expect((await errorCode(service.processAvatar(gif))).code).toBe('INVALID_IMAGE');
  });

  it('rechaza archivos de más de 5 MB', async () => {
    const big = Buffer.alloc(MAX_IMAGE_BYTES + 1);
    expect((await errorCode(service.processAvatar(big))).code).toBe('FILE_TOO_LARGE');
  });
});
