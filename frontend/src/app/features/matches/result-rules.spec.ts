/**
 * Mismos casos que el backend (engine/results.spec.ts): esta copia valida en vivo el formulario.
 */
import { type MatchRulesContext, type ResultInput, evaluateResult, matchContext } from './result-rules';

const ctx = (over: Partial<MatchRulesContext> = {}): MatchRulesContext => ({
  targetA: 30, targetB: 30, inningsLimit: 50, allowDraws: true, ...over,
});
const res = (over: Partial<ResultInput> = {}): ResultInput => ({
  caromsA: 30, caromsB: 20, innings: 40, highRunA: 5, highRunB: 4, ...over,
});
const fields = (r: ReturnType<typeof evaluateResult>) => r.errors.map((e) => e.field);

describe('result-rules (validación en vivo)', () => {
  it('gana quien llega a la distancia; no se puede pasar de ella', () => {
    expect(evaluateResult(res(), ctx())).toMatchObject({ valid: true, winnerSide: 'A', decidedBy: 'DISTANCIA' });
    expect(fields(evaluateResult(res({ caromsA: 31 }), ctx()))).toEqual(['caromsA']);
  });

  it('valida la mayor serie y que la partida haya terminado', () => {
    expect(fields(evaluateResult(res({ highRunB: 21 }), ctx()))).toEqual(['highRunB']);
    expect(fields(evaluateResult(res({ innings: 10, highRunA: 2 }), ctx()))).toEqual(['highRunA']);
    expect(fields(evaluateResult(res({ caromsA: 25 }), ctx()))).toEqual(['result']);
    expect(fields(evaluateResult(res({ innings: 51 }), ctx()))).toContain('innings');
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
    const h = (allowDraws = true) => matchContext({ distance: 30, handicap: true, inningsLimit: 50, allowDraws }, 20, 15);
    const limit = (caromsA: number, caromsB: number) => res({ caromsA, caromsB, innings: 50, highRunA: 3, highRunB: 2 });
    expect(evaluateResult(limit(16, 12), h())).toMatchObject({ advantageA: 0, advantageB: 5, scoreA: 16, scoreB: 17, winnerSide: 'B' });
    expect(evaluateResult(limit(17, 12), h())).toMatchObject({ valid: true, winnerSide: null, decidedBy: 'EMPATE' });
    expect(evaluateResult(limit(17, 12), h(false))).toMatchObject({ valid: false, needsTiebreak: true });
  });
});
