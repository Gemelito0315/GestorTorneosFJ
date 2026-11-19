import { type MatchMark, average, best, compareBestMatch, compareHighRun, sumTotals, toStatLine, winRate } from './stats-math.js';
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

  it('sumTotals suma todo y la mayor serie es el máximo', () => {
    const t = sumTotals([
      { played: 3, won: 2, drawn: 0, lost: 1, playedWithStats: 2, caroms: 40, caromsAgainst: 30, innings: 50, highRun: 6 },
      { played: 1, won: 1, drawn: 0, lost: 0, playedWithStats: 1, caroms: 20, caromsAgainst: 10, innings: 20, highRun: 4 },
    ]);
    expect(toStatLine(t)).toMatchObject({ played: 4, won: 3, caroms: 60, innings: 70, highRun: 6, average: 0.857, winRate: 75 });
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

  it('mayor serie: la serie y luego la más reciente', () => {
    const a = mark({ matchId: 1, highRun: 8, playedAt: new Date('2026-01-01') });
    const b = mark({ matchId: 2, highRun: 8, playedAt: new Date('2026-02-01') });
    const c = mark({ matchId: 3, highRun: 5 });
    expect(best([a, b, c], compareHighRun)!.matchId).toBe(2);
    expect(best([], compareHighRun)).toBeNull();
  });
});
