import { describe, expect, it } from 'vitest';
import { type SetMatchRulesContext, evaluateSetMatch, setMatchContext } from './match-result.js';
import { computeGroupStandings, type StandingMatch, type StandingMember } from './standings.js';

const setCtx = (over: Partial<SetMatchRulesContext> = {}): SetMatchRulesContext => ({
  targetA: 15,
  targetB: 15,
  inningsLimit: 20,
  allowDraws: true,
  equalizingInning: true,
  bestOfSets: 3,
  setTiebreakMode: 'CHOICE',
  ...over,
});

const winA = (setNumber: number, breakSide: 'A' | 'B' = 'A') => ({
  setNumber,
  breakSide,
  caromsA: 15,
  caromsB: 10,
  inningsA: 10,
  inningsB: breakSide === 'A' ? 10 : 10,
  highRunA: 4,
  highRunB: 3,
  highRunInningA: 2,
  highRunInningB: 4,
});

const winB = (setNumber: number, breakSide: 'A' | 'B' = 'B') => ({
  setNumber,
  breakSide,
  caromsA: 9,
  caromsB: 15,
  inningsA: 12,
  inningsB: 12,
  highRunA: 3,
  highRunB: 5,
  highRunInningA: 1,
  highRunInningB: 6,
});

const tiedSet = (setNumber: number, breakSide: 'A' | 'B' = 'A') => ({
  setNumber,
  breakSide,
  caromsA: 15,
  caromsB: 15,
  inningsA: 10,
  inningsB: 10,
  highRunA: 5,
  highRunB: 4,
  highRunInningA: 3,
  highRunInningB: 5,
});

describe('evaluateSetMatch (partidas por sets)', () => {
  it('acepta 2-0 al mejor de 3 y calcula totales y mayor serie', () => {
    const r = evaluateSetMatch({ sets: [winA(1, 'A'), winA(2, 'B')] }, setCtx());
    expect(r.valid).toBe(true);
    expect(r.complete).toBe(true);
    expect(r.winnerSide).toBe('A');
    expect(r.setsA).toBe(2);
    expect(r.setsB).toBe(0);
    expect(r.caromsA).toBe(30);
    expect(r.caromsB).toBe(20);
    expect(r.inningsA).toBe(20);
    expect(r.inningsB).toBe(20);
    expect(r.highRunA).toBe(4);
    expect(r.highRunInningA).toBe(2);
  });

  it('permite guardar progreso parcial set a set mientras la partida sigue EN_JUEGO', () => {
    const r = evaluateSetMatch({ sets: [winA(1, 'A')], allowPartial: true }, setCtx());
    expect(r.valid).toBe(true);
    expect(r.complete).toBe(false);
    expect(r.winnerSide).toBeNull();
    expect(r.setsA).toBe(1);
    expect(r.setsB).toBe(0);
  });

  it('rechaza progreso incompleto si allowPartial es false', () => {
    const r = evaluateSetMatch({ sets: [winA(1, 'A'), winB(2, 'B')] }, setCtx());
    expect(r.valid).toBe(false);
    expect(r.errors[0].field).toBe('sets');
  });

  it('rechaza cargar un 3er set si la serie 2 de 3 ya quedó 2-0', () => {
    const r = evaluateSetMatch({ sets: [winA(1, 'A'), winA(2, 'B'), winB(3, 'A')] }, setCtx());
    expect(r.valid).toBe(false);
    expect(r.errors[0].field).toBe('sets[2]');
  });

  it('soporta 3-1 al mejor de 5', () => {
    const r = evaluateSetMatch(
      { sets: [winA(1, 'A'), winB(2, 'B'), winA(3, 'A'), winA(4, 'B')] },
      setCtx({ bestOfSets: 5 }),
    );
    expect(r.valid).toBe(true);
    expect(r.complete).toBe(true);
    expect(r.winnerSide).toBe('A');
    expect(r.setsA).toBe(3);
    expect(r.setsB).toBe(1);
  });

  it('desempata una serie igualada eligiendo JUGAR UN SET MÁS (EXTRA_SET)', () => {
    const emp = evaluateSetMatch(
      { sets: [winA(1, 'A'), winB(2, 'B'), tiedSet(3, 'A')], setTiebreakAction: 'EXTRA_SET', allowPartial: true },
      setCtx(),
    );
    expect(emp.valid).toBe(true);
    expect(emp.complete).toBe(false);
    expect(emp.needsTieResolution).toBe(true);

    const res = evaluateSetMatch(
      { sets: [winA(1, 'A'), winB(2, 'B'), tiedSet(3, 'A'), winB(4, 'B')] },
      setCtx(),
    );
    expect(res.valid).toBe(true);
    expect(res.complete).toBe(true);
    expect(res.winnerSide).toBe('B');
    expect(res.setsA).toBe(1);
    expect(res.setsB).toBe(2);
    expect(res.decidedBy).toBe('EXTRA_SET');
  });

  it('desempata una serie igualada con TIROS DE SALIDA ("penaltis")', () => {
    const r = evaluateSetMatch(
      {
        sets: [winA(1, 'A'), winB(2, 'B'), tiedSet(3, 'A')],
        setTiebreakAction: 'PENALTIES',
        tiebreakA: 2,
        tiebreakB: 4,
      },
      setCtx(),
    );
    expect(r.valid).toBe(true);
    expect(r.complete).toBe(true);
    expect(r.winnerSide).toBe('B');
    expect(r.decidedBy).toBe('DESEMPATE');
  });

  it('permite DEJAR EMPATE en grupos cuando la serie empata y bloquea DRAW en eliminación', () => {
    const groupDraw = evaluateSetMatch(
      { sets: [winA(1, 'A'), winB(2, 'B'), tiedSet(3, 'A')], setTiebreakAction: 'DRAW' },
      setCtx({ allowDraws: true }),
    );
    expect(groupDraw.valid).toBe(true);
    expect(groupDraw.complete).toBe(true);
    expect(groupDraw.winnerSide).toBeNull();
    expect(groupDraw.decidedBy).toBe('EMPATE');

    const elimDraw = evaluateSetMatch(
      { sets: [winA(1, 'A'), winB(2, 'B'), tiedSet(3, 'A')], setTiebreakAction: 'DRAW' },
      setCtx({ allowDraws: false }),
    );
    expect(elimDraw.valid).toBe(false);
    expect(elimDraw.errors[0].field).toBe('setTiebreakAction');
  });

  it('aplica hándicap y contrasalida correctamente por cada set', () => {
    const ctx = setMatchContext(
      { distance: 15, handicap: true, inningsLimit: 20, allowDraws: false, bestOfSets: 3, setTiebreakMode: 'PENALTIES' },
      18,
      12,
      false, // sin contrasalida: amarilla queda con 1 entrada menos cuando blanca llega
    );
    const s1 = {
      setNumber: 1,
      breakSide: 'A' as const,
      caromsA: 18,
      caromsB: 8,
      inningsA: 10,
      inningsB: 9,
      highRunA: 4,
      highRunB: 3,
      highRunInningA: 1,
      highRunInningB: 2,
    };
    const s2 = {
      setNumber: 2,
      breakSide: 'B' as const,
      caromsA: 18,
      caromsB: 10,
      inningsA: 11,
      inningsB: 11,
      highRunA: 5,
      highRunB: 2,
      highRunInningA: 3,
      highRunInningB: 1,
    };
    const r = evaluateSetMatch({ sets: [s1, s2] }, ctx);
    expect(r.valid).toBe(true);
    expect(r.complete).toBe(true);
    expect(r.winnerSide).toBe('A');
    expect(r.advantageA).toBe(0);
    expect(r.advantageB).toBe(6);
  });
});

describe('Tabla de posiciones con sets (3 / 2 / 1 pts y diferencia de sets)', () => {
  const members: StandingMember[] = [
    { playerId: 1, name: 'Ana', seed: null, withdrawn: false },
    { playerId: 2, name: 'Beto', seed: null, withdrawn: false },
    { playerId: 3, name: 'Carlos', seed: null, withdrawn: false },
  ];

  it('asigna 3 pts al ganador, 2 al empate, 1 al perdedor NORMAL y 0 si perdió por W.O.', () => {
    const finished: StandingMatch[] = [
      {
        playerAId: 1, playerBId: 2, outcome: 'NORMAL', winnerId: 1,
        caromsA: 30, caromsB: 22, inningsA: 20, inningsB: 20, highRunA: 5, highRunB: 4, setsA: 2, setsB: 1,
      },
      {
        playerAId: 1, playerBId: 3, outcome: 'NORMAL', winnerId: null,
        caromsA: 40, caromsB: 40, inningsA: 30, inningsB: 30, highRunA: 4, highRunB: 4, setsA: 1, setsB: 1,
      },
      {
        playerAId: 2, playerBId: 3, outcome: 'WO', winnerId: 2,
        caromsA: null, caromsB: null, inningsA: null, inningsB: null, highRunA: null, highRunB: null, setsA: null, setsB: null,
      },
    ];
    const st = computeGroupStandings({
      members,
      finished,
      totalMatches: 3,
      points: { win: 3, draw: 2, loss: 1 },
      tiebreakers: ['POINTS', 'SET_DIFFERENCE', 'GENERAL_AVERAGE'],
    });
    const byId = new Map(st.rows.map((r) => [r.playerId, r]));
    // Ana: 1 victoria (3) + 1 empate (2) = 5 pts, sets 3-2 (+1)
    expect(byId.get(1)!.points).toBe(5);
    expect(byId.get(1)!.setsWon).toBe(3);
    expect(byId.get(1)!.setsLost).toBe(2);
    expect(byId.get(1)!.setDiff).toBe(1);
    // Beto: 1 derrota NORMAL (1) + 1 W.O. ganado (3) = 4 pts
    expect(byId.get(2)!.points).toBe(4);
    // Carlos: 1 empate (2) + 1 W.O. perdido (0, NO suma el punto de derrota) = 2 pts
    expect(byId.get(3)!.points).toBe(2);
  });

  it('desempata por SET_DIFFERENCE antes de promedio general', () => {
    const finished: StandingMatch[] = [
      {
        playerAId: 1, playerBId: 3, outcome: 'NORMAL', winnerId: 1,
        caromsA: 30, caromsB: 15, inningsA: 30, inningsB: 30, highRunA: 3, highRunB: 2, setsA: 2, setsB: 0,
      },
      {
        playerAId: 2, playerBId: 3, outcome: 'NORMAL', winnerId: 2,
        caromsA: 42, caromsB: 30, inningsA: 20, inningsB: 20, highRunA: 6, highRunB: 4, setsA: 2, setsB: 1,
      },
      {
        playerAId: 1, playerBId: 2, outcome: 'NORMAL', winnerId: null,
        caromsA: 30, caromsB: 30, inningsA: 20, inningsB: 20, highRunA: 3, highRunB: 3, setsA: 1, setsB: 1,
      },
    ];
    const st = computeGroupStandings({
      members,
      finished,
      totalMatches: 3,
      points: { win: 3, draw: 2, loss: 1 },
      tiebreakers: ['POINTS', 'SET_DIFFERENCE', 'GENERAL_AVERAGE'],
    });
    // Ana y Beto empatan en 5 pts; Ana tiene +2 sets (3-1) vs Beto +1 set (3-2) aunque Beto tenga mejor promedio
    expect(st.rows[0].playerId).toBe(1);
    expect(st.rows[1].playerId).toBe(2);
  });
});
