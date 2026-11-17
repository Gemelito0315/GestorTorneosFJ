/**
 * Almacenamiento de archivos (fotos de jugadores, logos…).
 *
 * El resto de la app SOLO conoce esta interfaz y guarda en la base de datos la `key`
 * que devuelve `save()`. Para pasar a S3 o Cloudinary basta con escribir otra
 * implementación y cambiar el provider en StorageModule; no hay que migrar datos
 * ni tocar los servicios que la usan.
 *
 * Se usa una clase abstracta (y no una interface) para que sirva como token de inyección.
 */
export abstract class StorageService {
  /** Guarda el archivo y devuelve su clave, p. ej. "players/8f3c….webp". */
  abstract save(
    data: Buffer,
    options: { folder: string; extension: string; contentType: string },
  ): Promise<string>;

  /** Borra el archivo. No falla si ya no existe. */
  abstract delete(key: string): Promise<void>;

  /** URL pública absoluta para mostrar el archivo. */
  abstract publicUrl(key: string): string;
}
