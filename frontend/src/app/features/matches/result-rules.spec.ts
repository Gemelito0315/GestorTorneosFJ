/**
 * Mismos casos que el backend (engine/results.spec.ts): esta copia valida en vivo el formulario.
 */
import {
  type MatchRulesContext,
  type ResultInput,
  type SetMatchRulesContext,
  evaluateResult,
  evaluateSetMatch,
  expectedYellowInnings,
  matchContext,
} from './result-rules';

const ctx = (over: Partial<MatchRulesContext> = {}): MatchRulesContext => ({
  targetA: 30, targetB: 30, inningsLimit: 50, allowDraws: true, equalizingInning: true, ...over,
});
/** A sale con la blanca y llega a 30 en 40 entradas; B (amarilla) hace 20. */
const res = (over: Partial<ResultInput> & { innings?: number } = {}): ResultInput => {
  const { innings, ...rest } = over;
  return {
    breakSide: 'A', caromsA: 30, caromsB: 20, inningsA: innings ?? 40, inningsB: innings ?? 40,
    highRunA: 5, highRunB: 4, highRunInningA: 12, highRunInningB: 7, ...rest,
  };
};
const fields = (r: ReturnType<typeof evaluateResult>) => r.errors.map((e) => e.field);

describe('result-rules (validación en vivo)', () => {
  it('gana quien llega a la distancia; no se puede pasar de ella', () => {
    expect(evaluateResult(res(), ctx())).toMatchObject({ valid: true, winnerSide: 'A', decidedBy: 'DISTANCIA' });
    expect(fields(evaluateResult(res({ caromsA: 31 }), ctx()))).toEqual(['caromsA']);
  });

  it('valida la mayor serie, su entrada y que la partida haya terminado', () => {
    expect(fields(evaluateResult(res({ highRunB: 21 }), ctx()))).toEqual(['highRunB']);
    expect(fields(evaluateResult(res({ innings: 10, highRunA: 2, highRunInningA: 5, highRunInningB: 5 }), ctx()))).toEqual(['highRunA']);
    expect(fields(evaluateResult(res({ highRunInningA: null }), ctx()))).toEqual(['highRunInningA']);
    expect(fields(evaluateResult(res({ highRunInningA: 41 }), ctx()))).toEqual(['highRunInningA']);
    expect(fields(evaluateResult(res({ caromsA: 25 }), ctx()))).toEqual(['result']);
    expect(fields(evaluateResult(res({ innings: 51 }), ctx()))).toEqual(['inningsA', 'inningsB']);
  });

  it('contrasalida: con ella la amarilla iguala (empate); sin ella termina con una entrada menos', () => {
    expect(evaluateResult(res({ caromsB: 30 }), ctx())).toMatchObject({ valid: true, winnerSide: null, decidedBy: 'EMPATE' });
    expect(fields(evaluateResult(res({ inningsB: 39 }), ctx()))).toEqual(['inningsB']);
    const noEq = ctx({ equalizingInning: false });
    expect(evaluateResult(res({ inningsB: 39 }), noEq)).toMatchObject({ valid: true, winnerSide: 'A' });
    expect(fields(evaluateResult(res(), noEq))).toEqual(['inningsB']);
    expect(fields(evaluateResult(res({ caromsB: 30, inningsB: 39 }), noEq))).toEqual(['caromsB']);
  });

  it('sugiere las entradas de la amarilla', () => {
    expect(expectedYellowInnings(25, true, true)).toBe(25);
    expect(expectedYellowInnings(25, true, false)).toBe(24);
    expect(expectedYellowInnings(25, false, false)).toBe(25);
  });

  it('límite de entradas: gana quien tiene más; igualados → empate o desempate obligatorio', () => {
    expect(evaluateResult(res({ caromsA: 22, caromsB: 25, innings: 50 }), ctx())).toMatchObject({ winnerSide: 'B', decidedBy: 'LIMITE_ENTRADAS' });
    const tied = res({ caromsA: 20, caromsB: 20, innings: 50 });
    expect(evaluateResult(tied, ctx())).toMatchObject({ valid: true, winnerSide: null });
    expect(evaluateResult(tied, ctx({ allowDraws: false }))).toMatchObject({ valid: false, needsTiebreak: true });
    expect(evaluateResult({ ...tied, tiebreakA: 1, tiebreakB: 1 }, ctx({ allowDraws: false })).valid).toBe(false);
    expect(evaluateResult({ ...tied, tiebreakA: 0, tiebreakB: 2 }, ctx({ allowDraws: false }))).toMatchObject({ valid: true, winnerSide: 'B', decidedBy: 'DESEMPATE' });
  });

  it('hándicap: A a 20 y B a 15 → B con +5; al límite A 16 vs B 12 + 5 = 17 gana B; 17 vs 17 empate', () => {
    const h = (allowDraws = true) => matchContext({ distance: 30, handicap: true, inningsLimit: 50, allowDraws }, 20, 15, true);
    const limit = (caromsA: number, caromsB: number) => res({ caromsA, caromsB, innings: 50, highRunA: 3, highRunB: 2 });
    expect(evaluateResult(limit(16, 12), h())).toMatchObject({ advantageA: 0, advantageB: 5, scoreA: 16, scoreB: 17, winnerSide: 'B' });
    expect(evaluateResult(limit(17, 12), h())).toMatchObject({ valid: true, winnerSide: null, decidedBy: 'EMPATE' });
    expect(evaluateResult(limit(17, 12), h(false))).toMatchObject({ valid: false, needsTiebreak: true });
  });

  it('contrasalida + hándicap: B (blanca) llega a 15 y A iguala a 20 → empate; sin contrasalida A queda con una entrada menos', () => {
    const rules = { distance: 20, handicap: true, inningsLimit: 20, allowDraws: true };
    const draw = { breakSide: 'B' as const, caromsA: 20, caromsB: 15, inningsA: 10, inningsB: 10, highRunA: 4, highRunB: 3, highRunInningA: 2, highRunInningB: 9 };
    expect(evaluateResult(draw, matchContext(rules, 20, 15, true))).toMatchObject({ valid: true, winnerSide: null, scoreA: 20, scoreB: 20 });
    const ko = matchContext({ ...rules, allowDraws: false }, 20, 15, false);
    expect(evaluateResult({ ...draw, caromsA: 18, inningsA: 9 }, ko)).toMatchObject({ valid: true, winnerSide: 'B' });
    expect(fields(evaluateResult({ ...draw, caromsA: 18 }, ko))).toEqual(['inningsA']);
  });

  it('sets: permite progreso parcial, finaliza al llegar a 2 sets y soporta set extra / penaltis / empate', () => {
    const sCtx: SetMatchRulesContext = {
      targetA: 15, targetB: 15, inningsLimit: 20, allowDraws: true, equalizingInning: true,
      bestOfSets: 3, setTiebreakMode: 'CHOICE',
    };
    const s1 = { setNumber: 1, breakSide: 'A' as const, caromsA: 15, caromsB: 10, inningsA: 10, inningsB: 10, highRunA: 4, highRunB: 3, highRunInningA: 2, highRunInningB: 4 };
    const s2 = { setNumber: 2, breakSide: 'B' as const, caromsA: 15, caromsB: 9, inningsA: 12, inningsB: 12, highRunA: 5, highRunB: 2, highRunInningA: 3, highRunInningB: 1 };
    const s2Lost = { setNumber: 2, breakSide: 'B' as const, caromsA: 8, caromsB: 15, inningsA: 10, inningsB: 10, highRunA: 2, highRunB: 4, highRunInningA: 1, highRunInningB: 3 };
    const s3Tied = { setNumber: 3, breakSide: 'A' as const, caromsA: 15, caromsB: 15, inningsA: 10, inningsB: 10, highRunA: 4, highRunB: 4, highRunInningA: 2, highRunInningB: 5 };

    expect(evaluateSetMatch({ sets: [s1], allowPartial: true }, sCtx)).toMatchObject({ valid: true, complete: false, setsA: 1, setsB: 0 });
    expect(evaluateSetMatch({ sets: [s1, s2] }, sCtx)).toMatchObject({ valid: true, complete: true, winnerSide: 'A', setsA: 2, setsB: 0 });
    expect(evaluateSetMatch({ sets: [s1, s2Lost, s3Tied], setTiebreakAction: 'PENALTIES', tiebreakA: 1, tiebreakB: 3 }, sCtx))
      .toMatchObject({ valid: true, complete: true, winnerSide: 'B', decidedBy: 'DESEMPATE' });
    expect(evaluateSetMatch({ sets: [s1, s2Lost, s3Tied], setTiebreakAction: 'DRAW' }, sCtx))
      .toMatchObject({ valid: true, complete: true, winnerSide: null, decidedBy: 'EMPATE' });
  });
});
