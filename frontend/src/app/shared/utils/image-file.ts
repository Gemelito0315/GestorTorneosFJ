/** Mismas reglas que el backend (ImageService). El backend vuelve a validar el contenido real. */
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const ACCEPTED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const ACCEPT_ATTRIBUTE = ACCEPTED_IMAGE_TYPES.join(',');

/** Valida una foto ANTES de subirla. Devuelve el mensaje de error o null si es válida. */
export function validateImageFile(file: Pick<File, 'type' | 'size'>): string | null {
  if (!(ACCEPTED_IMAGE_TYPES as readonly string[]).includes(file.type)) {
    return 'Formato no permitido. Usa una foto JPG, PNG o WEBP.';
  }
  if (file.size > MAX_IMAGE_BYTES) {
    const mb = (file.size / 1024 / 1024).toFixed(1).replace('.', ',');
    return `La foto pesa ${mb} MB y el máximo es 5 MB.`;
  }
  return null;
}
