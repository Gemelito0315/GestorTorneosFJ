import type { TournamentConfig } from '../../../../core/api/api.types';
import { formatDate, formatDateRange } from '../../../tournaments/tournament-labels';
import * as ops from './format-ops';

const base = (): TournamentConfig => ({
  version: 1,
  rules: {
    distance: 30,
    inningsLimit: 50,
    allowDraws: true,
    points: { win: 2, draw: 1, loss: 0 },
    tiebreakers: ['POINTS', 'HEAD_TO_HEAD', 'GENERAL_AVERAGE'],
    handicap: false,
  },
  phases: [
    { type: 'GRUPOS', name: 'Grupos', groups: { mode: 'GROUP_COUNT', value: 4 }, legs: 1, qualifiersPerGroup: 2, bestRanked: null },
    { type: 'ELIMINACION', name: 'Final', entrants: 8, pairing: 'GROUP_CROSS', thirdPlaceMatch: false },
  ],
});

describe('operaciones del editor de formato', () => {
  it('no modifican el objeto original (inmutables)', () => {
    const config = base();
    const snapshot = JSON.stringify(config);
    ops.updateRules(config, { distance: 40 });
    ops.updatePhase(config, 0, { name: 'Otra' });
    ops.movePhase(config, 0, 1);
    expect(JSON.stringify(config)).toBe(snapshot);
  });

  it('cambiar el tipo de fase pone valores por defecto y conserva el nombre', () => {
    const next = ops.changePhaseType(base(), 0, 'TODOS_CONTRA_TODOS');
    expect(next.phases[0]).toEqual({ type: 'TODOS_CONTRA_TODOS', name: 'Grupos', legs: 1, qualifiers: 0 });
    // Una eliminación que no es la primera fase se cruza por ranking
    const ko = ops.changePhaseType(ops.changePhaseType(base(), 1, 'GRUPOS'), 1, 'ELIMINACION');
    expect(ko.phases[1]).toMatchObject({ type: 'ELIMINACION', pairing: 'RANKED' });
  });

  it('agregar fase después de grupos con 2 clasificados propone el cruce 1A-2B', () => {
    const one = { ...base(), phases: [base().phases[0]] };
    expect(ops.addPhase(one).phases[1]).toMatchObject({ type: 'ELIMINACION', pairing: 'GROUP_CROSS' });
  });

  it('mover, quitar (nunca la última) y límites', () => {
    const moved = ops.movePhase(base(), 0, 1);
    expect(moved.phases.map((p) => p.type)).toEqual(['ELIMINACION', 'GRUPOS']);
    expect(ops.movePhase(base(), 0, -1).phases.map((p) => p.type)).toEqual(['GRUPOS', 'ELIMINACION']);
    const single = ops.removePhase(base(), 1);
    expect(single.phases).toHaveLength(1);
    expect(ops.removePhase(single, 0).phases).toHaveLength(1);
  });

  it('sobrescribir y heredar reglas por fase', () => {
    let c = ops.setOverride(base(), 1, 'distance', 35);
    expect(c.phases[1].overrides).toEqual({ distance: 35 });
    c = ops.setOverride(c, 1, 'distance', undefined);
    expect(c.phases[1].overrides).toBeUndefined(); // vacío → se quita
  });

  it('desempates: reordenar, agregar y nunca quedar vacío', () => {
    let c = ops.moveTiebreaker(base(), 2, -1);
    expect(c.rules.tiebreakers).toEqual(['POINTS', 'GENERAL_AVERAGE', 'HEAD_TO_HEAD']);
    c = ops.toggleTiebreaker(c, 'HIGH_RUN');
    expect(c.rules.tiebreakers.at(-1)).toBe('HIGH_RUN');
    c = { ...c, rules: { ...c.rules, tiebreakers: ['POINTS'] } };
    expect(ops.toggleTiebreaker(c, 'POINTS').rules.tiebreakers).toEqual(['POINTS']);
  });

  it('readNumber: vacío → null y trunca decimales', () => {
    const ev = (value: string) => ({ target: { value } }) as unknown as Event;
    expect(ops.readNumber(ev(''))).toBeNull();
    expect(ops.readNumber(ev('12.7'))).toBe(12);
    expect(ops.readNumber(ev('abc'))).toBeNull();
  });
});

describe('fechas', () => {
  it('formatea sin depender de la zona horaria', () => {
    expect(formatDate('2026-12-05')).toBe('5 dic 2026');
    expect(formatDateRange('2026-12-05', '2026-12-09')).toBe('5 dic 2026 – 9 dic 2026');
    expect(formatDateRange('2026-12-05', null)).toBe('5 dic 2026');
  });
});
