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
});
