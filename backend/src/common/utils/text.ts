/**
 * Normaliza texto para búsquedas: minúsculas, sin tildes ni diéresis y con espacios simples.
 * "  José   PÉREZ " → "jose perez"; "Bogotá" → "bogota"; "Ñuñoa" → "nunoa".
 */
export function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Limpia texto para mostrar: quita espacios sobrantes sin cambiar mayúsculas ni tildes. */
export function cleanText(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

/** Palabras de búsqueda normalizadas: "José  Pérez" → ["jose", "perez"]. */
export function searchTerms(value: string | undefined): string[] {
  return value ? normalizeText(value).split(' ').filter(Boolean) : [];
}
