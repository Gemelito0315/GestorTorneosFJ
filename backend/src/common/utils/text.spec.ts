import { cleanText, normalizeText, searchTerms } from './text.js';

describe('normalizeText', () => {
  it('quita tildes, diéresis y la ñ, y pasa a minúsculas', () => {
    expect(normalizeText('José PÉREZ')).toBe('jose perez');
    expect(normalizeText('Bogotá')).toBe('bogota');
    expect(normalizeText('Güemes Ñuñoa')).toBe('guemes nunoa');
  });

  it('colapsa espacios', () => {
    expect(normalizeText('  María   del  Carmen ')).toBe('maria del carmen');
  });
});

describe('cleanText', () => {
  it('quita espacios sobrantes sin tocar mayúsculas ni tildes', () => {
    expect(cleanText('  San   José ')).toBe('San José');
  });
});

describe('searchTerms', () => {
  it('separa en palabras normalizadas', () => {
    expect(searchTerms(' José  Pérez ')).toEqual(['jose', 'perez']);
    expect(searchTerms('')).toEqual([]);
    expect(searchTerms(undefined)).toEqual([]);
  });
});
