import { MAX_IMAGE_BYTES, validateImageFile } from './image-file';
import { initials, normalizeText, similarCity } from './text';

describe('text utils', () => {
  it('normalizeText quita tildes y mayúsculas', () => {
    expect(normalizeText('  José   PÉREZ ')).toBe('jose perez');
  });

  it('initials toma hasta dos iniciales', () => {
    expect(initials('José Antonio Pérez')).toBe('JA');
    expect(initials('ana')).toBe('A');
    expect(initials('  Óscar   Muñoz ')).toBe('ÓM');
  });

  describe('similarCity', () => {
    const cities = ['Bogotá', 'Medellín', 'Cali'];
    it('sugiere la ortografía existente', () => {
      expect(similarCity('bogota', cities)).toBe('Bogotá');
      expect(similarCity('MEDELLIN ', cities)).toBe('Medellín');
    });
    it('no sugiere nada si ya está bien escrita o es nueva', () => {
      expect(similarCity('Bogotá', cities)).toBeNull();
      expect(similarCity('Pereira', cities)).toBeNull();
      expect(similarCity('', cities)).toBeNull();
    });
  });
});

describe('validateImageFile', () => {
  it('acepta JPG, PNG y WEBP de hasta 5 MB', () => {
    expect(validateImageFile({ type: 'image/jpeg', size: 1000 })).toBeNull();
    expect(validateImageFile({ type: 'image/png', size: MAX_IMAGE_BYTES })).toBeNull();
    expect(validateImageFile({ type: 'image/webp', size: 1 })).toBeNull();
  });

  it('rechaza otros formatos', () => {
    expect(validateImageFile({ type: 'image/gif', size: 1000 })).toContain('Formato no permitido');
    expect(validateImageFile({ type: 'application/pdf', size: 1000 })).toContain('Formato no permitido');
  });

  it('rechaza archivos de más de 5 MB indicando el peso', () => {
    expect(validateImageFile({ type: 'image/jpeg', size: 7.3 * 1024 * 1024 })).toBe(
      'La foto pesa 7,3 MB y el máximo es 5 MB.',
    );
  });
});
