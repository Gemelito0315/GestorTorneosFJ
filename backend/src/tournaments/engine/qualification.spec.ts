/**
 * Clasificación entre grupos, siembra "Clasificado nº k" y tabla general (sin base de datos).
 * Regla del dueño: SIEMPRE primero la posición en el grupo, luego los criterios del formato (sin
 * HEAD_TO_HEAD) con PUNTOS TOTALES; los empates que deciden algo quedan "por definir".
 */
import { buildFixture } from './build-fixture.js';
import type { Tiebreaker, TournamentConfig } from './config.types.js';
import { seededRng } from './random.js';
import {
  type StandingMatch,
  computeGroupStandings,
  computeOverallStandings,
  computePhaseQualification,
  manualOrderLookup,
} from './standings.js';
import { entrants, koMatches, planToState, play, sync } from './state-testing.js';

const POINTS = { win: 2, draw: 1, loss: 0 };

/** Partida terminada: A hace `ca`, B hace `cb` en `inn` entradas; `w` = ganador (null = empate). */
const m = (a: number, b: number, w: number | null, ca: number, cb: number, inn = 20, hrA = 4, hrB = 4): StandingMatch => ({
  playerAId: a, playerBId: b, outcome: 'NORMAL', winnerId: w, caromsA: ca, caromsB: cb, inningsA: inn, inningsB: inn, highRunA: hrA, highRunB: hrB,
});

function group(id: number, ids: number[], matches: StandingMatch[], tiebreakers: Tiebreaker[] = ['POINTS', 'GENERAL_AVERAGE']) {
  const members = ids.map((p) => ({ playerId: p, name: `J${p}`, seed: p, withdrawn: false }));
  return {
    groupId: id,
    groupName: `Grupo ${id}`,
    members,
    standings: computeGroupStandings({ members, finished: matches, totalMatches: matches.length, points: POINTS, tiebreakers }),
  };
}

describe('clasificación entre grupos: primero la posición en el grupo', () => {
  it('cuadro RANKED: todos los 1º antes que los 2º, aunque un 2º tenga más puntos y mejor promedio', () => {
    // Grupo 1: el 1º (J1) gana justo; Grupo 2: el 2º (J5) tiene números mejores que J1
    const g1 = group(1, [1, 2, 3], [m(1, 2, 1, 20, 19, 40), m(1, 3, 1, 20, 19, 40), m(2, 3, 2, 20, 1, 40)]);
    const g2 = group(2, [4, 5, 6, 7], [
      m(4, 5, 4, 20, 19, 10), m(4, 6, 4, 20, 1, 10), m(4, 7, 4, 20, 1, 10),
      m(5, 6, 5, 20, 1, 10), m(5, 7, 5, 20, 1, 10), m(6, 7, 6, 20, 1, 10),
    ]);
    expect(g2.standings.rows[1]).toMatchObject({ playerId: 5, points: 4 });
    const q = computePhaseQualification({ groups: [g1, g2], qualifiersPerGroup: 2, bestRanked: null, tiebreakers: ['POINTS', 'GENERAL_AVERAGE'], rankingNeeded: true });
    expect(q.ranking.map((r) => [r.playerId, r.level])).toEqual([[4, 1], [1, 1], [5, 2], [2, 2]]);
  });

  it('dentro de la posición manda el orden de criterios del FORMATO (aquí la serie antes que el promedio)', () => {
    // J1: mejor promedio, serie 3 · J4: peor promedio, serie 9. Mismos puntos.
    const g1 = group(1, [1, 2], [m(1, 2, 1, 20, 10, 10, 3, 2)]);
    const g2 = group(2, [4, 5], [m(4, 5, 4, 20, 10, 40, 9, 2)]);
    const byRun = computePhaseQualification({ groups: [g1, g2], qualifiersPerGroup: 1, bestRanked: null, tiebreakers: ['POINTS', 'HIGH_RUN', 'GENERAL_AVERAGE'], rankingNeeded: true });
    expect(byRun.ranking.map((r) => r.playerId)).toEqual([4, 1]);
    const byAvg = computePhaseQualification({ groups: [g1, g2], qualifiersPerGroup: 1, bestRanked: null, tiebreakers: ['POINTS', 'GENERAL_AVERAGE', 'HIGH_RUN'], rankingNeeded: true });
    expect(byAvg.ranking.map((r) => r.playerId)).toEqual([1, 4]);
  });

  it('grupos de distinto tamaño: se comparan los PUNTOS TOTALES (no por partida jugada)', () => {
    // J1 (grupo de 4): 2G 1P = 4 pts en 3 partidas, mejor promedio. J5 (grupo de 3): 2G = 4 pts en 2 partidas.
    const g1 = group(1, [1, 2, 3, 4], [
      m(1, 2, 1, 20, 5, 10), m(1, 3, 1, 20, 5, 10), m(1, 4, 4, 19, 20, 10),
      m(2, 3, 2, 20, 5, 30), m(2, 4, 4, 5, 20, 30), m(3, 4, 4, 5, 20, 30),
    ]);
    const g2 = group(2, [5, 6, 7], [m(5, 6, 5, 20, 5, 40), m(5, 7, 5, 20, 5, 40), m(6, 7, 6, 20, 5, 40)]);
    // El 1º del grupo 1 es J4 (6 pts); comparamos los 2º: J1 (4 pts en 3 PJ) vs J6 (2 pts)… y los 1º: J4 6 pts vs J5 4 pts
    const q = computePhaseQualification({ groups: [g1, g2], qualifiersPerGroup: 2, bestRanked: null, tiebreakers: ['POINTS', 'GENERAL_AVERAGE'], rankingNeeded: true });
    expect(g1.standings.rows.map((r) => r.playerId).slice(0, 2)).toEqual([4, 1]);
    expect(q.ranking[0].playerId).toBe(4); // 6 pts > 4 pts (por partida sería 2,0 = 2,0 y decidiría el promedio)
    // Igualados en puntos totales (J1 4 pts en 3 PJ vs J5 4 pts en 2 PJ): decide el promedio, no los puntos por partida
    const firsts = computePhaseQualification({
      groups: [group(1, [1, 2, 3], [m(1, 2, 1, 20, 5, 10), m(1, 3, 1, 20, 5, 10), m(2, 3, 2, 20, 5, 10)]), g2],
      qualifiersPerGroup: 1, bestRanked: null, tiebreakers: ['POINTS', 'GENERAL_AVERAGE'], rankingNeeded: true,
    });
    expect(firsts.ranking.map((r) => r.playerId)).toEqual([1, 5]); // ambos 4 pts; J1 promedio 2,0 > J5 0,5
  });
});

describe('empates que deciden algo y empates que no', () => {
  // Dos grupos de 3 idénticos: los 3º (J3 y J6) empatan en TODO
  const twin = () => [
    group(1, [1, 2, 3], [m(1, 2, 1, 20, 10), m(1, 3, 1, 20, 10), m(2, 3, 2, 20, 10)]),
    group(2, [4, 5, 6], [m(4, 5, 4, 20, 10), m(4, 6, 4, 20, 10), m(5, 6, 5, 20, 10)]),
  ];

  it('empate en el corte de los mejores terceros: el lugar queda "por definir" y se reporta (nunca por siembra)', () => {
    const q = computePhaseQualification({ groups: twin(), qualifiersPerGroup: 2, bestRanked: { position: 3, count: 1 }, tiebreakers: ['POINTS', 'GENERAL_AVERAGE'], rankingNeeded: false });
    expect(q.ranking.at(-1)).toMatchObject({ playerId: null, level: 3, kind: 'MEJOR_POSICION' });
    expect(q.ties).toEqual([expect.objectContaining({ playerIds: expect.arrayContaining([3, 6]), manual: false })]);
  });

  it('el orden manual del ADMIN resuelve el empate del corte', () => {
    const q = computePhaseQualification({
      groups: twin(), qualifiersPerGroup: 2, bestRanked: { position: 3, count: 1 }, tiebreakers: ['POINTS', 'GENERAL_AVERAGE'],
      rankingNeeded: false, manual: manualOrderLookup([[6, 3]]),
    });
    expect(q.ranking.at(-1)).toMatchObject({ playerId: 6, kind: 'MEJOR_POSICION' });
    expect(q.qualified.get(6)).toBe('MEJOR_POSICION');
    expect(q.qualified.has(3)).toBe(false);
  });

  it('un empate entre posiciones que NO clasifican (3º y 4º) no bloquea el cuadro', () => {
    const g1 = group(1, [1, 2, 3, 4], [m(1, 2, 1, 20, 10), m(1, 3, 1, 20, 10), m(1, 4, 1, 20, 10), m(2, 3, 2, 20, 10), m(2, 4, 2, 20, 10), m(3, 4, null, 20, 20)]);
    const g2 = group(2, [5, 6, 7, 8], [m(5, 6, 5, 20, 12, 30), m(5, 7, 5, 20, 10), m(5, 8, 5, 20, 10), m(6, 7, 6, 20, 15), m(6, 8, 6, 20, 11), m(7, 8, 7, 20, 13)]);
    // (los 1º y los 2º de cada grupo tienen números distintos: ese orden sí se conoce)
    expect(g1.standings.rows.slice(2).every((r) => r.tieUnresolved)).toBe(true);
    const q = computePhaseQualification({ groups: [g1, g2], qualifiersPerGroup: 2, bestRanked: null, tiebreakers: ['POINTS', 'GENERAL_AVERAGE'], rankingNeeded: true });
    expect(q.ranking.every((r) => r.playerId !== null)).toBe(true);
  });
});

describe('cuadro RANKED desde grupos (fixture completo)', () => {
  it('Clasificado nº1 contra el último, y los 1º de grupo arriba en la siembra', () => {
    const config: TournamentConfig = {
      version: 1,
      rules: { distance: 15, handicap: false, allowDraws: true, tiebreakers: ['POINTS', 'GENERAL_AVERAGE'], inningsLimit: 15, points: POINTS },
      phases: [
        { type: 'GRUPOS', name: 'Fase de grupos', groups: { mode: 'PLAYERS_PER_GROUP', value: 3 }, qualifiersPerGroup: 2, legs: 1, bestRanked: null },
        { type: 'ELIMINACION', name: 'Fase final', entrants: 8, pairing: 'RANKED', thirdPlaceMatch: false },
      ],
    };
    const s = planToState(buildFixture(config, entrants(12), seededRng(1)));
    for (const x of s.matches.filter((y) => y.phaseId === 1)) play(x, Math.min(x.playerAId!, x.playerBId!), { innings: 15 });
    const { computed } = sync(s);
    const q = computed.qualification.get(1)!;
    expect(q.ranking.map((r) => r.level)).toEqual([1, 1, 1, 1, 2, 2, 2, 2]);
    const p1 = koMatches(s).find((x) => x.round === 1 && x.order === 1)!;
    expect([p1.playerAId, p1.playerBId]).toEqual([q.ranking[0].playerId, q.ranking[7].playerId]);
  });
});

describe('tabla general de la fase de grupos', () => {
  const groups = () => [
    group(1, [1, 2, 3], [m(1, 2, 1, 20, 10, 10), m(1, 3, 1, 20, 10, 10), m(2, 3, 2, 20, 10, 10)]),
    group(2, [4, 5, 6], [m(4, 5, 4, 20, 10, 40), m(4, 6, 4, 20, 10, 40), m(5, 6, 5, 20, 10, 40)]),
  ];

  it('ordena a todos con los criterios del formato y marca los clasificados; sin cuadro RANKED no muestra siembra', () => {
    const g = groups();
    const qualification = computePhaseQualification({ groups: g, qualifiersPerGroup: 1, bestRanked: null, tiebreakers: ['POINTS', 'GENERAL_AVERAGE'], rankingNeeded: false });
    const rows = computeOverallStandings({ groups: g, tiebreakers: ['POINTS', 'HEAD_TO_HEAD', 'GENERAL_AVERAGE'], qualification, showSeed: false });
    expect(rows.map((r) => r.playerId)).toEqual([1, 4, 2, 5, 3, 6]);
    expect(rows.map((r) => r.position)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(rows.every((r) => r.seed === null)).toBe(true);
    expect(rows.filter((r) => r.qualificationConfirmed).map((r) => r.playerId)).toEqual([1, 4]);
    expect(rows[1]).toMatchObject({ groupName: 'Grupo 2', groupPosition: 1 });
  });

  it('con cuadro RANKED muestra la siembra; los empatados en todo comparten posición', () => {
    const twin = [
      group(1, [1, 2], [m(1, 2, 1, 20, 10)]),
      group(2, [4, 5], [m(4, 5, 4, 20, 10)]),
    ];
    const qualification = computePhaseQualification({ groups: twin, qualifiersPerGroup: 1, bestRanked: null, tiebreakers: ['POINTS', 'GENERAL_AVERAGE'], rankingNeeded: true, manual: manualOrderLookup([[4, 1]]) });
    const rows = computeOverallStandings({ groups: twin, tiebreakers: ['POINTS', 'GENERAL_AVERAGE'], qualification, showSeed: true });
    expect(rows.slice(0, 2).map((r) => r.position)).toEqual([1, 1]);
    expect(rows.slice(0, 2).every((r) => r.tieUnresolved)).toBe(true);
    expect(Object.fromEntries(rows.slice(0, 2).map((r) => [r.playerId, r.seed]))).toEqual({ 4: 1, 1: 2 });
  });
});
