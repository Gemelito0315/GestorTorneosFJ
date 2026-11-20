import { ShiftDrawError, buildShiftGroups } from './build-fixture.js';
import type { TournamentConfig } from './config.types.js';
import { seededRng } from './random.js';
import { assignTables, planGroupNumbers, shiftFormatProblem, shiftTables, tableWarning } from './shifts.js';
import { entrants } from './state-testing.js';

const at = (h: number) => new Date(Date.UTC(2026, 10, 20, h));

describe('planGroupNumbers', () => {
  it('numera los grupos en orden cronológico de los turnos, no de creación', () => {
    const { firstNumbers, locked } = planGroupNumbers([
      { id: 1, startsAt: at(19), groupCount: 10, started: false, currentFirst: null },
      { id: 2, startsAt: at(14), groupCount: 10, started: false, currentFirst: null },
      { id: 3, startsAt: at(14), groupCount: 0, started: false, currentFirst: null }, // sin sortear
      { id: 4, startsAt: at(22), groupCount: 11, started: false, currentFirst: null },
    ]);
    expect([...firstNumbers]).toEqual([[2, 1], [1, 11], [4, 21]]);
    expect(locked).toEqual([]);
  });

  it('con la misma hora decide el id', () => {
    const { firstNumbers } = planGroupNumbers([
      { id: 7, startsAt: at(14), groupCount: 2, started: false, currentFirst: null },
      { id: 5, startsAt: at(14), groupCount: 3, started: false, currentFirst: null },
    ]);
    expect(firstNumbers.get(5)).toBe(1);
    expect(firstNumbers.get(7)).toBe(4);
  });

  it('un turno empezado no puede cambiar de números', () => {
    // El turno 2 (19 h) ya empezó con Grupo 11…20; volver a sortear el 1 con 9 grupos lo correría
    const shifts = [
      { id: 1, startsAt: at(14), groupCount: 9, started: false, currentFirst: 1 },
      { id: 2, startsAt: at(19), groupCount: 10, started: true, currentFirst: 11 },
    ];
    expect(planGroupNumbers(shifts).locked).toEqual([2]);
    // Manteniendo la cantidad de grupos no se renumera nada
    expect(planGroupNumbers([{ ...shifts[0], groupCount: 10 }, shifts[1]]).locked).toEqual([]);
    // Pasar a las 20 h un turno sorteado de 10 grupos lo pondría antes que nadie... después del empezado: lo corre
    const moved = [{ ...shifts[0], groupCount: 10, startsAt: at(20) }, shifts[1]];
    expect(planGroupNumbers(moved).locked).toEqual([2]);
    // Un turno sin sortear puede ir a cualquier hora
    const empty = { id: 3, startsAt: at(10), groupCount: 0, started: false, currentFirst: null };
    expect(planGroupNumbers([empty, { ...shifts[0], groupCount: 10 }, shifts[1]]).locked).toEqual([]);
  });
});

describe('assignTables', () => {
  const tables = shiftTables(
    [{ venueId: 'b', tables: [2, 1] }, { venueId: 'a', tables: [5] }],
    [{ id: 'a', name: 'Club A' }, { id: 'b', name: 'Club B' }],
  );

  it('una mesa por grupo, sede por sede', () => {
    expect(tables).toEqual([
      { venueName: 'Club B', tableNumber: 1 },
      { venueName: 'Club B', tableNumber: 2 },
      { venueName: 'Club A', tableNumber: 5 },
    ]);
    const r = assignTables(3, tables);
    expect(r.tables.map((t) => [t?.tableNumber, t?.turn])).toEqual([[1, 1], [2, 1], [5, 1]]);
    expect(r.warning).toBeNull();
  });

  it('más grupos que mesas: reparte equilibrado y avisa', () => {
    const eight = Array.from({ length: 8 }, (_, i) => ({ venueName: null, tableNumber: i + 1 }));
    const r = assignTables(10, eight);
    expect(r.tables.map((t) => `${t?.tableNumber}.${t?.turn}`)).toEqual(['1.1', '2.1', '3.1', '4.1', '5.1', '6.1', '7.1', '8.1', '1.2', '2.2']);
    expect(r.warning).toBe('10 grupos y 8 mesas: 2 grupos comparten mesa y juegan después del otro grupo de esa mesa.');
    expect(tableWarning(9, 8)).toContain('1 grupo comparte mesa y juega');
    // Ninguna mesa tiene dos grupos más que otra
    const perTable = new Map<number, number>();
    for (const t of assignTables(21, eight).tables) perTable.set(t!.tableNumber, (perTable.get(t!.tableNumber) ?? 0) + 1);
    expect(Math.max(...perTable.values()) - Math.min(...perTable.values())).toBeLessThanOrEqual(1);
  });

  it('sin mesas los grupos quedan sin mesa', () => {
    expect(assignTables(2, [])).toEqual({ tables: [null, null], warning: null });
  });
});

const config: TournamentConfig = {
  version: 1,
  rules: { distance: 20, inningsLimit: 20, allowDraws: true, points: { win: 2, draw: 1, loss: 0 }, tiebreakers: ['POINTS'], handicap: false },
  phases: [
    { type: 'GRUPOS', name: 'Grupos', groups: { mode: 'PLAYERS_PER_GROUP', value: 5 }, legs: 1, qualifiersPerGroup: 2, bestRanked: null },
    { type: 'ELIMINACION', name: 'Eliminación', entrants: 'AUTO', pairing: 'RANKED', thirdPlaceMatch: false },
  ],
};

describe('buildShiftGroups', () => {
  it('numera desde el primer número del turno y la clave es el número', () => {
    const { groups, matches } = buildShiftGroups(config, 0, { firstNumber: 7, entrants: entrants(12) }, seededRng(1));
    expect(groups.map((g) => [g.key, g.name, g.members.length])).toEqual([['7', 'Grupo 7', 4], ['8', 'Grupo 8', 4], ['9', 'Grupo 9', 4]]);
    expect(matches).toHaveLength(18);
    expect(new Set(matches.map((m) => m.groupKey))).toEqual(new Set(['7', '8', '9']));
  });

  it('mantener la cantidad de grupos', () => {
    const { groups } = buildShiftGroups(config, 0, { firstNumber: 1, entrants: entrants(12), groupCount: 2 }, seededRng(1));
    expect(groups.map((g) => g.members.length)).toEqual([6, 6]);
  });

  it('rechaza grupos que no sirven para el formato', () => {
    expect(() => buildShiftGroups(config, 0, { firstNumber: 1, entrants: entrants(2) })).toThrow(ShiftDrawError);
    // 6 jugadores, 5 por grupo → 2 grupos de 3: sirve (clasifican 2)
    expect(buildShiftGroups(config, 0, { firstNumber: 1, entrants: entrants(6) }).groups).toHaveLength(2);
    expect(() => buildShiftGroups(config, 0, { firstNumber: 1, entrants: entrants(6), groupCount: 3 })).toThrow(/al menos 3/);
  });
});

describe('shiftFormatProblem', () => {
  it('turnos = grupos por "jugadores por grupo" y, si sigue, eliminación con los que clasifiquen', () => {
    expect(shiftFormatProblem(config)).toBeNull();
    expect(shiftFormatProblem({ ...config, phases: [config.phases[0]] })).toBeNull();
    const fixed = structuredClone(config);
    (fixed.phases[1] as { entrants: number }).entrants = 8;
    expect(shiftFormatProblem(fixed)).toMatch(/los que clasifiquen/);
    const count = structuredClone(config);
    (count.phases[0] as { groups: { mode: string } }).groups.mode = 'GROUP_COUNT';
    expect(shiftFormatProblem(count)).toMatch(/jugadores por grupo/);
    expect(shiftFormatProblem({ ...config, phases: [config.phases[1]] })).toMatch(/fase de grupos/);
  });
});
