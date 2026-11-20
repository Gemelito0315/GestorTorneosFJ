import {
  DEFAULT_CATEGORY_DISTANCES,
  PLAYER_CATEGORIES,
  categoryDistancesProblems,
  distanceForCategory,
  readCategoryDistances,
} from './categories.js';

describe('categorías y distancias', () => {
  it('orden de menor a mayor y +2 por categoría desde Especial 18', () => {
    expect(PLAYER_CATEGORIES).toEqual(['ESPECIAL', 'TERCERA', 'SEGUNDA', 'SEGUNDA_ASCENSO', 'PRIMERA', 'ELITE']);
    expect(PLAYER_CATEGORIES.map((c) => DEFAULT_CATEGORY_DISTANCES[c])).toEqual([18, 20, 22, 24, 26, 28]);
  });

  it('la distancia sale de la tabla del torneo', () => {
    const table = { ...DEFAULT_CATEGORY_DISTANCES, PRIMERA: 30 };
    expect(distanceForCategory(table, 'PRIMERA')).toBe(30);
    expect(distanceForCategory(table, 'TERCERA')).toBe(20);
  });

  it('valida la tabla: las 6 categorías con enteros entre 1 y 200', () => {
    expect(categoryDistancesProblems({ ...DEFAULT_CATEGORY_DISTANCES })).toEqual([]);
    const { ELITE: _, ...sinElite } = DEFAULT_CATEGORY_DISTANCES;
    expect(categoryDistancesProblems(sinElite)).toEqual([expect.stringContaining('Élite')]);
    expect(categoryDistancesProblems({ ...DEFAULT_CATEGORY_DISTANCES, TERCERA: 0 })).toHaveLength(1);
    expect(categoryDistancesProblems({ ...DEFAULT_CATEGORY_DISTANCES, TERCERA: 20.5 })).toHaveLength(1);
    expect(categoryDistancesProblems({ ...DEFAULT_CATEGORY_DISTANCES, CUARTA: 16 })).toEqual(['"CUARTA" no es una categoría.']);
  });

  it('lee la tabla guardada completando lo que falte con el valor por defecto', () => {
    expect(readCategoryDistances(null)).toEqual(DEFAULT_CATEGORY_DISTANCES);
    expect(readCategoryDistances({ PRIMERA: 25, ELITE: 'x' })).toEqual({ ...DEFAULT_CATEGORY_DISTANCES, PRIMERA: 25 });
  });
});
