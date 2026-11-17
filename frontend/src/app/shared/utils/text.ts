/** Igual que en el backend: minúsculas, sin tildes y espacios simples ("Bogotá " → "bogota"). */
export function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Iniciales para avatares: "José Antonio Pérez" → "JA"; "Ana" → "A". */
export function initials(name: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .map((w) => w.replace(/[^\p{L}\p{N}]/gu, ''))
    .filter(Boolean);
  return words
    .slice(0, 2)
    .map((w) => w.charAt(0).toUpperCase())
    .join('');
}

/**
 * Si `input` es la misma ciudad que una existente pero escrita distinto
 * ("bogota" vs "Bogotá"), devuelve la existente; si no, null.
 */
export function similarCity(input: string, existing: readonly string[]): string | null {
  const normalized = normalizeText(input);
  if (!normalized) return null;
  const match = existing.find((city) => normalizeText(city) === normalized);
  return match && match !== input.trim() ? match : null;
}
