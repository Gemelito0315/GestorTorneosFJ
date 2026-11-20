import { type MatchMark, type Totals, average, best, compareBestMatch, compareHighRun, sumTotals, toStatLine, winRate } from './stats-math.js';
import { computeStats } from '../tournaments/engine/standings.js';

const mark = (over: Partial<MatchMark>): MatchMark => ({
  matchId: 1, caroms: 20, innings: 20, highRun: 3, playedAt: new Date('2026-11-01T20:00:00Z'), ...over,
});

describe('stats-math', () => {
  it('promedio con el mismo redondeo que la tabla de posiciones', () => {
    const s = computeStats(1, [
      { playerAId: 1, playerBId: 2, outcome: 'NORMAL', winnerId: 1, caromsA: 30, caromsB: 12, inningsA: 41, inningsB: 41, highRunA: 5, highRunB: 3 },
    ], { win: 2, draw: 1, loss: 0 });
    expect(average(30, 41)).toBe(s.average);
    expect(average(0, 0)).toBe(0);
  });

  it('% de victorias con un decimal', () => {
    expect(winRate(2, 3)).toBe(66.7);
    expect(winRate(0, 0)).toBe(0);
  });

  const totals = (over: Partial<Totals>): Totals => ({
    played: 1, won: 1, drawn: 0, lost: 0, playedWithStats: 1, caroms: 20, caromsAgainst: 10, innings: 20, highRun: 4,
    highRunInning: 2, highRunAt: new Date('2026-11-01T20:00:00Z'), highRunMatchId: 1, bestMatchAverage: 1, ...over,
  });

  it('sumTotals suma todo; la mayor serie y el promedio particular son el máximo', () => {
    const t = sumTotals([
      totals({ played: 3, won: 2, lost: 1, playedWithStats: 2, caroms: 40, caromsAgainst: 30, innings: 50, highRun: 6, highRunInning: 7, bestMatchAverage: 1.25 }),
      totals({ highRun: 4, highRunInning: 3, bestMatchAverage: 1.5 }),
    ]);
    const line = toStatLine(t);
    expect(line).toMatchObject({ played: 4, won: 3, caroms: 60, innings: 70, highRun: 6, highRunInning: 7, bestMatchAverage: 1.5, average: 0.857, winRate: 75 });
    // Los datos internos para combinar fases no salen en la API
    expect(line).not.toHaveProperty('highRunAt');
    expect(line).not.toHaveProperty('highRunMatchId');
  });

  it('sumTotals: si la mayor serie se repite entre fases, manda la primera vez (y sin serie no hay entrada)', () => {
    const later = totals({ highRun: 6, highRunInning: 9, highRunAt: new Date('2026-11-05'), highRunMatchId: 2 });
    const earlier = totals({ highRun: 6, highRunInning: 4, highRunAt: new Date('2026-11-02'), highRunMatchId: 8 });
    expect(sumTotals([later, earlier]).highRunInning).toBe(4);
    expect(sumTotals([earlier, later]).highRunInning).toBe(4);
    const none = totals({ highRun: 0, highRunInning: null, highRunAt: null, highRunMatchId: null });
    expect(sumTotals([none]).highRunInning).toBeNull();
  });

  describe('mejor promedio particular', () => {
    it('gana el mayor promedio exacto (aunque redondeado sea igual)', () => {
      // 2/3 = 0.6667 y 0.66666… redondeados a 3 decimales son iguales, pero 667/1000 > 2/3
      const a = mark({ matchId: 1, caroms: 2, innings: 3 });
      const b = mark({ matchId: 2, caroms: 667, innings: 1000 });
      expect(best([a, b], compareBestMatch)!.matchId).toBe(2);
    });

    it('con el mismo promedio gana la de más carambolas, y luego la más reciente', () => {
      const small = mark({ matchId: 1, caroms: 10, innings: 10 });
      const big = mark({ matchId: 2, caroms: 20, innings: 20 });
      expect(best([small, big], compareBestMatch)!.matchId).toBe(2);
      const older = mark({ matchId: 3, playedAt: new Date('2026-01-01') });
      const newer = mark({ matchId: 4, playedAt: new Date('2026-06-01') });
      expect(best([older, newer], compareBestMatch)!.matchId).toBe(4);
    });
  });

  it('mayor serie: la serie y luego la PRIMERA vez que la hizo (como ENT. SERIE en las tablas)', () => {
    const a = mark({ matchId: 1, highRun: 8, playedAt: new Date('2026-01-01') });
    const b = mark({ matchId: 2, highRun: 8, playedAt: new Date('2026-02-01') });
    const c = mark({ matchId: 3, highRun: 5 });
    expect(best([b, a, c], compareHighRun)!.matchId).toBe(1);
    // Misma fecha: el id menor
    const d = mark({ matchId: 7, highRun: 8, playedAt: new Date('2026-01-01') });
    expect(best([d, a], compareHighRun)!.matchId).toBe(1);
    expect(best([], compareHighRun)).toBeNull();
  });
});
