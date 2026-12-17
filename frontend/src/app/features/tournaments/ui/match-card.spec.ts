import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { TournamentMatch } from '../../../core/api/api.types';
import { makeMatch, side } from '../../matches/testing';
import { MatchCard } from './match-card';

function render(match: TournamentMatch) {
  TestBed.configureTestingModule({ providers: [provideRouter([])] });
  const fixture = TestBed.createComponent(MatchCard);
  fixture.componentRef.setInput('match', match);
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}
const text = (el: HTMLElement) => el.textContent?.replace(/\s+/g, ' ') ?? '';

describe('MatchCard', () => {
  it('muestra el resultado con la ventaja del hándicap aparte, entradas, promedio y mayor serie', () => {
    const el = render(
      makeMatch(
        { status: 'FINALIZADA', a: side(1, 'José Pérez', { target: 20 }), b: side(2, 'Martín Gómez', { target: 15, advantage: 5 }) },
        { caromsA: 16, caromsB: 12, inningsA: 50, inningsB: 50, highRunA: 3, highRunB: 2, winnerId: 2, winnerSide: 'B', outcome: 'NORMAL' },
      ),
    );
    const scores = [...el.querySelectorAll('.match__score')].map((s) => s.textContent?.trim());
    expect(scores).toEqual(['16', '12 (+5) = 17']);
    expect(el.querySelector('.is-winner')?.textContent).toContain('Martín Gómez');
    expect(text(el)).toContain('50 entr.');
    expect(text(el)).toContain('Prom. 0,320 / 0,240');
    expect(text(el)).toContain('MS 3 / 2');
  });

  it('sin contrasalida muestra las entradas de cada jugador y su promedio exacto', () => {
    const el = render(
      makeMatch({ status: 'FINALIZADA' }, { breakSide: 'A', caromsA: 30, caromsB: 24, inningsA: 25, inningsB: 24, highRunA: 5, highRunB: 4, winnerId: 1, winnerSide: 'A', outcome: 'NORMAL' }),
    );
    expect(text(el)).toContain('25 / 24 entr.');
    expect(text(el)).toContain('Prom. 1,200 / 1,000');
  });

  it('marca el desempate y el W.O. (sin números)', () => {
    const tiebreak = render(
      makeMatch({ status: 'FINALIZADA' }, { caromsA: 20, caromsB: 20, inningsA: 50, inningsB: 50, highRunA: 3, highRunB: 4, tiebreakA: 2, tiebreakB: 1, winnerId: 1, winnerSide: 'A', outcome: 'NORMAL' }),
    );
    expect(text(tiebreak)).toContain('Desempate 2-1');

    TestBed.resetTestingModule();
    const wo = render(makeMatch({ status: 'FINALIZADA' }, { winnerId: 2, winnerSide: 'B', outcome: 'WO', outcomeNote: 'No se presentó' }));
    expect(wo.querySelector('.badge')?.textContent).toContain('W.O.');
    expect(text(wo)).toContain('No se presentó');
    expect(wo.querySelector('.is-winner')?.textContent).toContain('Martín Gómez');
  });

  it('destaca "En juego" con la mesa', () => {
    const el = render(makeMatch({ status: 'EN_JUEGO', tableNumber: 3 }));
    expect(el.querySelector('.match')?.classList).toContain('is-live');
    expect(text(el)).toContain('En juego · Mesa 3');
  });

  it('muestra el marcador en sets y el detalle de cada set', () => {
    const el = render(
      makeMatch(
        { status: 'FINALIZADA' },
        {
          caromsA: 42,
          caromsB: 33,
          inningsA: 30,
          inningsB: 30,
          highRunA: 5,
          highRunB: 4,
          setsA: 2,
          setsB: 1,
          sets: [
            { id: 1, setNumber: 1, breakSide: 'A', caromsA: 15, caromsB: 10, inningsA: 10, inningsB: 10, highRunA: 5, highRunB: 3, highRunInningA: 2, highRunInningB: 4, tiebreakA: null, tiebreakB: null, winnerId: 1, winnerSide: 'A' },
            { id: 2, setNumber: 2, breakSide: 'B', caromsA: 12, caromsB: 15, inningsA: 10, inningsB: 10, highRunA: 4, highRunB: 4, highRunInningA: 1, highRunInningB: 3, tiebreakA: null, tiebreakB: null, winnerId: 2, winnerSide: 'B' },
            { id: 3, setNumber: 3, breakSide: 'A', caromsA: 15, caromsB: 8, inningsA: 10, inningsB: 10, highRunA: 4, highRunB: 2, highRunInningA: 3, highRunInningB: 2, tiebreakA: null, tiebreakB: null, winnerId: 1, winnerSide: 'A' },
          ],
          winnerId: 1,
          winnerSide: 'A',
          outcome: 'NORMAL',
        },
      ),
    );
    const scores = [...el.querySelectorAll('.match__score')].map((s) => s.textContent?.trim());
    expect(scores).toEqual(['2', '1']);
    expect(text(el)).toContain('Sets: 15-10, 12-15, 15-8');
  });
});
