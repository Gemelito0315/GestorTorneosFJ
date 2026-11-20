/**
 * Caso real: Nacional de Bandas 2026 (PDF "Resultados fase de grupos").
 * 201 jugadores → 41 grupos (37 de 5 y 4 de 4) → 3 por grupo = 123 clasificados
 * → ronda de ajuste: 5 directos a la ronda de 64 y 118 juegan 59 partidas.
 *
 * Se prueba con un solo sorteo y con 4 turnos (50, 50, 50, 51): con turnos los grupos se sortean
 * DENTRO de cada turno y se numeran globalmente (Grupo 1…41); el cuadro y la ronda de ajuste no cambian.
 */
import { ADJUSTMENT_ROUND_NAME, adjustmentRound } from './bracket.js';
import { buildFixture, buildKnockoutPlan, buildPhaseShells, buildShiftGroups, countQualifiers } from './build-fixture.js';
import type { TournamentConfig } from './config.types.js';
import { validateTournamentConfig } from './config-validator.js';
import { type Rng, seededRng } from './random.js';
import { type PhaseQualification, observationFor } from './standings.js';
import { appendPhasePlan, entrants, planToState, sync, tick } from './state-testing.js';
import type { StateMatch } from './tournament-state.js';

const config: TournamentConfig = {
  version: 1,
  rules: {
    distance: 20, inningsLimit: 20, allowDraws: true, points: { win: 2, draw: 1, loss: 0 },
    tiebreakers: ['POINTS', 'GENERAL_AVERAGE', 'HIGH_RUN'], handicap: false, equalizingInning: true,
  },
  phases: [
    { type: 'GRUPOS', name: 'Fase de grupos', groups: { mode: 'PLAYERS_PER_GROUP', value: 5 }, legs: 1, qualifiersPerGroup: 3, bestRanked: null },
    { type: 'ELIMINACION', name: 'Eliminación', entrants: 'AUTO', pairing: 'RANKED', thirdPlaceMatch: false, overrides: { equalizingInning: false } },
  ],
};

/** Resultado válido y variado (semilla fija = sin empates). Gana el de menor id; A sale con la blanca. */
function playGroupMatch(m: StateMatch, rng: Rng) {
  const int = (min: number, max: number) => min + Math.floor(rng() * (max - min + 1));
  const reached = rng() < 0.5;
  const winnerCaroms = reached ? 20 : int(4, 19);
  const innings = reached ? int(8, 20) : 20; // con contrasalida la amarilla completa la entrada: iguales
  const loserCaroms = int(0, winnerCaroms - 1);
  const aWins = m.playerAId! < m.playerBId!;
  const [ca, cb] = aWins ? [winnerCaroms, loserCaroms] : [loserCaroms, winnerCaroms];
  const hr = (c: number) => Math.max(Math.ceil(c / innings), int(0, Math.min(c, 9)));
  const [hrA, hrB] = [hr(ca), hr(cb)];
  const at = tick();
  Object.assign(m, {
    status: 'FINALIZADA', outcome: 'NORMAL', isAutomatic: false, startedAt: at, playedAt: at,
    winnerId: aWins ? m.playerAId : m.playerBId, breakSide: 'A',
    caromsA: ca, caromsB: cb, inningsA: innings, inningsB: innings,
    highRunA: hrA, highRunB: hrB,
    highRunInningA: hrA > 0 ? 1 + (m.id % innings) : null,
    highRunInningB: hrB > 0 ? 1 + ((m.id + 3) % innings) : null,
  });
}

describe('ronda de ajuste', () => {
  it('es el cuadro con byes de siempre', () => {
    expect(adjustmentRound(123)).toEqual({ bracketSize: 128, direct: 5, adjustmentPlayers: 118, adjustmentMatches: 59, nextRound: 64 });
    expect(adjustmentRound(60)).toEqual({ bracketSize: 64, direct: 4, adjustmentPlayers: 56, adjustmentMatches: 28, nextRound: 32 });
    expect(adjustmentRound(122)).toMatchObject({ direct: 6, adjustmentPlayers: 116 });
    expect(adjustmentRound(64)).toMatchObject({ direct: 64, adjustmentPlayers: 0 }); // sin ajuste
  });

  it('clasificados = Σ min(clasificados por grupo, elegibles) + mejores N.º', () => {
    expect(countQualifiers([5, 5, 4], 3, null)).toBe(9);
    expect(countQualifiers([5, 2, 4], 3, null)).toBe(8); // un grupo se quedó con 2 elegibles
    expect(countQualifiers([4, 4, 3], 2, { position: 3, count: 2 })).toBe(8);
    expect(countQualifiers([4, 2, 2], 2, { position: 3, count: 2 })).toBe(7); // 6 directos + 1: solo un grupo tiene 3º
  });

  it('"los que clasifiquen": el validador calcula el cuadro y solo lo admite después de grupos con RANKED', () => {
    const { valid, summary } = validateTournamentConfig(config, 201);
    expect(valid).toBe(true);
    expect(summary.phases[1]).toMatchObject({ entrants: 123, byes: 5, autoEntrants: true, matchCount: 122 });
    expect(summary.phases[1].rounds?.slice(0, 2)).toEqual([ADJUSTMENT_ROUND_NAME, 'Ronda de 64']);
    expect(summary.phases[1].description).toContain('5 pasan directo a Ronda de 64 y 118 juegan la ronda de ajuste');
    // Con el cuadro ya generado (p. ej. 122 por retiros) el resumen muestra sus lugares reales
    const real = validateTournamentConfig(config, 201, { autoKnockoutEntrants: new Map([[1, 122]]) }).summary.phases[1];
    expect(real).toMatchObject({ entrants: 122, byes: 6 });
    expect(real.description).toContain('Entran los que clasifiquen (122)');
    // Sin inscritos todavía también es válido (el tamaño se conoce al sortear)
    expect(validateTournamentConfig(config).valid).toBe(true);

    const cross = structuredClone(config);
    cross.phases[1] = { ...cross.phases[1], pairing: 'GROUP_CROSS' } as TournamentConfig['phases'][1];
    expect(validateTournamentConfig(cross).errors.map((e) => e.path)).toContain('phases[1].pairing');

    const first: TournamentConfig = {
      ...config,
      phases: [{ type: 'ELIMINACION', name: 'KO', entrants: 'AUTO', pairing: 'SEEDED', thirdPlaceMatch: false }],
    };
    expect(validateTournamentConfig(first, 8).errors.map((e) => e.path)).toContain('phases[0].entrants');
  });
});

describe('Nacional de Bandas 2026: 41 grupos → 123 clasificados → ronda de ajuste', () => {
  it('reproduce el reparto del PDF', () => {
    const players = entrants(201).map((e) => ({ ...e, seed: null }));
    const plan = buildFixture(config, players, seededRng(1));
    const sizes = plan.phases[0].groups.map((g) => g.members.length);
    expect(sizes).toHaveLength(41);
    expect(sizes.filter((s) => s === 5)).toHaveLength(37);
    expect(sizes.filter((s) => s === 4)).toHaveLength(4);
    // El cuadro ya sale con los 123 que clasificarían
    expect(plan.phases[1].settings.bracket).toMatchObject({ size: 128, byes: 5, entrants: 123, auto: true });

    const state = planToState(plan);
    const rng = seededRng(1); // sorteo 1 + resultados 1: sin empates (otras semillas pueden empatar)
    for (const m of state.matches.filter((x) => x.phaseId === 1)) playGroupMatch(m, rng);
    const { computed } = sync(state);
    expect(computed.unresolvedTies).toEqual([]);

    // 123 clasificados: todos los 1º, luego los 2º, luego los 3º
    const q = computed.qualification.get(1)!;
    const seeds = q.ranking.map((r) => r.playerId!);
    expect(seeds).toHaveLength(123);
    expect(new Set(seeds).size).toBe(123);
    expect(q.ranking.map((r) => r.level)).toEqual([...Array(41).fill(1), ...Array(41).fill(2), ...Array(41).fill(3)]);

    // "Generar cuadro" con los que clasificaron (mismo tamaño: el cuadro queda igual)
    appendPhasePlan(state, buildKnockoutPlan(config, 1, seeds.length));
    sync(state);
    const ko = state.matches.filter((m) => m.phaseId === 2);
    const ajuste = ko.filter((m) => m.round === 1);
    const r64 = ko.filter((m) => m.round === 2);
    expect(ajuste).toHaveLength(59);
    expect(ajuste.every((m) => m.roundName === ADJUSTMENT_ROUND_NAME)).toBe(true);
    expect(r64[0].roundName).toBe('Ronda de 64');

    // Directos = los 5 mejores del orden global; ajuste = mejor contra peor (6‑123 … 64‑65)
    const seedOf = (id: number | null) => seeds.indexOf(id!) + 1;
    const direct = r64.flatMap((m) => [m.playerAId, m.playerBId]).filter((x) => x !== null).map(seedOf);
    expect(direct.sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5]);
    const pairs = ajuste.map((m) => [seedOf(m.playerAId), seedOf(m.playerBId)].sort((a, b) => a - b));
    expect(pairs.every(([a, b]) => a + b === 129)).toBe(true);
    expect(pairs.flat()).toHaveLength(118);

    // Columna OBSERVACIÓN como en el PDF
    const adj = adjustmentRound(123);
    const labels = players.map((p) => observationFor(p.playerId, q, adj, { groupPhaseComplete: true }));
    expect(labels.filter((l) => l === 'Directo a ronda de 64')).toHaveLength(5);
    expect(labels.filter((l) => l === 'Ronda de ajuste')).toHaveLength(118);
    expect(labels.filter((l) => l === 'Eliminado')).toHaveLength(78);
  });

  it('con 4 turnos: grupos sorteados dentro de cada turno, numerados del 1 al 41', () => {
    const players = entrants(201).map((e) => ({ ...e, seed: null }));
    const turnos = [players.slice(0, 50), players.slice(50, 100), players.slice(100, 150), players.slice(150)];

    const plan = buildPhaseShells(config);
    expect(plan.phases.map((p) => [p.groups.length, p.matches.length])).toEqual([[0, 0], [0, 0]]);
    let firstNumber = 1;
    const shiftOf = new Map<number, number>();
    turnos.forEach((members, i) => {
      for (const m of members) shiftOf.set(m.playerId, i);
      const { groups, matches } = buildShiftGroups(config, 0, { firstNumber, entrants: members }, seededRng(i + 1));
      firstNumber += groups.length;
      // Nadie se cruza con un jugador de otro turno
      for (const g of groups) expect(new Set(g.members.map((m) => shiftOf.get(m.playerId)))).toEqual(new Set([i]));
      plan.phases[0].groups.push(...groups);
      plan.phases[0].matches.push(...matches);
    });
    const sizes = plan.phases[0].groups.map((g) => g.members.length);
    expect(sizes).toHaveLength(41);
    expect(sizes.filter((s) => s === 5)).toHaveLength(37);
    expect(sizes.filter((s) => s === 4)).toHaveLength(4);
    expect(plan.phases[0].groups.map((g) => g.name)).toEqual(Array.from({ length: 41 }, (_, i) => `Grupo ${i + 1}`));

    const state = planToState(plan);
    const rng = seededRng(2);
    for (const m of state.matches) playGroupMatch(m, rng);
    const { computed } = sync(state);
    expect(computed.unresolvedTies).toEqual([]);
    const q = computed.qualification.get(1)!;
    const seeds = q.ranking.map((r) => r.playerId!);
    expect(seeds).toHaveLength(123);
    expect(q.ranking.map((r) => r.level)).toEqual([...Array(41).fill(1), ...Array(41).fill(2), ...Array(41).fill(3)]);

    appendPhasePlan(state, buildKnockoutPlan(config, 1, seeds.length));
    sync(state);
    const ko = state.matches.filter((m) => m.phaseId === 2);
    const ajuste = ko.filter((m) => m.round === 1);
    expect(ajuste).toHaveLength(59);
    const seedOf = (id: number | null) => seeds.indexOf(id!) + 1;
    const direct = ko.filter((m) => m.round === 2).flatMap((m) => [m.playerAId, m.playerBId]).filter((x) => x !== null).map(seedOf);
    expect(direct.sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5]);
    expect(ajuste.every((m) => seedOf(m.playerAId) + seedOf(m.playerBId) === 129)).toBe(true);
  });

  it('con menos clasificados el cuadro se rehace: 122 → 6 directos y 58 partidas de ajuste', () => {
    const plan = buildKnockoutPlan(config, 1, 122);
    expect(plan.settings.bracket).toMatchObject({ size: 128, byes: 6, entrants: 122, auto: true });
    expect(plan.matches.filter((m) => m.round === 1)).toHaveLength(58);
    expect(plan.matches[0].a.label).toMatch(/^Clasificado nº/);
  });

  it('observación: nada mientras la fase no termina; sin byes dice la primera ronda', () => {
    const q: PhaseQualification = {
      complete: true,
      ranking: [1, 2, 3, 4].map((playerId) => ({ playerId, groupId: 1, level: 1, kind: 'DIRECTO' as const })),
      order: [],
      qualified: new Map([1, 2, 3, 4].map((id) => [id, 'DIRECTO' as const])),
      ties: [],
    };
    expect(observationFor(1, q, adjustmentRound(4), { groupPhaseComplete: false })).toBeNull();
    expect(observationFor(1, q, adjustmentRound(4), { groupPhaseComplete: true })).toBe('Clasificado a semifinal');
    expect(observationFor(9, q, adjustmentRound(4), { groupPhaseComplete: true })).toBe('Eliminado');
    const pending = { ...q, ranking: [...q.ranking.slice(0, 3), { ...q.ranking[3], playerId: null }] };
    expect(observationFor(9, pending, adjustmentRound(4), { groupPhaseComplete: true })).toBeNull();
  });

  it('observación con un empate sin resolver: solo queda en blanco lo que el empate decide', () => {
    // 6 clasificados → cuadro de 8: 2 directos y 4 en la ronda de ajuste
    const adj = adjustmentRound(6);
    const entry = (playerId: number | null, groupId: number) => ({ playerId, groupId, level: 1, kind: 'DIRECTO' as const });
    const base: PhaseQualification = {
      complete: true,
      ranking: [entry(null, 1), entry(null, 2), entry(3, 3), entry(4, 1), entry(5, 2), entry(6, 3)],
      order: [],
      qualified: new Map([1, 2, 3, 4, 5, 6].map((id) => [id, 'DIRECTO' as const])),
      ties: [{ playerIds: [1, 2], from: 1, to: 2, manual: false }],
    };
    const obs = (id: number, q: PhaseQualification, groupId?: number) => observationFor(id, q, adj, { groupPhaseComplete: true, groupId });
    // Empatados en los puestos 1-2: los dos pasan directo de todas formas
    expect(obs(1, base)).toBe('Directo a semifinal');
    // Los demás no clasificados SÍ están eliminados (antes quedaban en blanco)
    expect(obs(9, base, 1)).toBe('Eliminado');
    // Empate entre el 2.º y el 3.º: uno va directo y el otro a la ronda de ajuste → no se sabe
    const split = { ...base, ranking: [entry(1, 1), entry(null, 2), entry(null, 3), entry(4, 1), entry(5, 2), entry(6, 3)], ties: [{ playerIds: [2, 3], from: 2, to: 3, manual: false }] };
    expect(obs(2, split)).toBeNull();
    expect(obs(9, split, 2)).toBe('Eliminado');
    // Lugar por definir por un empate DENTRO del grupo 2: en blanco solo para los de ese grupo
    const inner = { ...base, ranking: [entry(1, 1), entry(2, 2), entry(3, 3), entry(4, 1), entry(null, 2), entry(6, 3)], ties: [] };
    expect(obs(9, inner, 2)).toBeNull();
    expect(obs(10, inner, 1)).toBe('Eliminado');
  });
});
