import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { MatchRound, MatchSide, TournamentMatch } from '../../../core/api/api.types';
import { Bracket } from './bracket';

const player = (id: number, name: string): MatchSide => ({
  player: { id, name, city: 'Bogotá', photoUrl: null },
  label: name,
  sourceType: 'PLAYER',
  sourceMatchId: null,
  target: 30,
  advantage: 0,
  withdrawn: false,
});
const pending = (label: string, sourceType: MatchSide['sourceType'] = 'MATCH_WINNER'): MatchSide => ({
  player: null,
  label,
  sourceType,
  sourceMatchId: 1,
  target: null,
  advantage: 0,
  withdrawn: false,
});
const match = (id: number, order: number, round: number, roundName: string, a: MatchSide, b: MatchSide): TournamentMatch => ({
  id,
  order,
  round,
  roundName,
  leg: null,
  groupId: null,
  status: 'PENDIENTE',
  scheduledAt: null,
  startedAt: null,
  playedAt: null,
  venueName: null,
  tableNumber: null,
  updatedAt: '2026-11-20T00:00:00.000Z',
  a,
  b,
  result: {
    breakSide: null, caromsA: null, caromsB: null, inningsA: null, inningsB: null,
    highRunA: null, highRunB: null, highRunInningA: null, highRunInningB: null, tiebreakA: null, tiebreakB: null,
    winnerId: null, winnerSide: null, outcome: null, outcomeNote: null, isAutomatic: false,
  },
});

/** 6 jugadores: cuartos (2 partidas), semis con dos que pasan directo, tercer puesto y final. */
const rounds: MatchRound[] = [
  { round: 1, name: 'Cuartos de final', matches: [match(1, 1, 1, 'Cuartos de final', player(4, 'Camilo'), player(5, 'Sofía')), match(2, 2, 1, 'Cuartos de final', player(3, 'Andrés'), player(6, 'Óscar'))] },
  { round: 2, name: 'Semifinal', matches: [match(3, 3, 2, 'Semifinal', player(1, 'José'), pending('Ganador P1')), match(4, 4, 2, 'Semifinal', player(2, 'Martín'), pending('Ganador P2'))] },
  { round: 3, name: 'Tercer puesto', matches: [match(5, 5, 3, 'Tercer puesto', pending('Perdedor P3', 'MATCH_LOSER'), pending('Perdedor P4', 'MATCH_LOSER'))] },
  { round: 3, name: 'Final', matches: [match(6, 6, 3, 'Final', pending('Ganador P3'), pending('Ganador P4'))] },
];

function render() {
  TestBed.configureTestingModule({ providers: [provideRouter([])] });
  const fixture = TestBed.createComponent(Bracket);
  fixture.componentRef.setInput('rounds', rounds);
  fixture.detectChanges();
  return fixture;
}

describe('Bracket (cuadro de eliminación)', () => {
  it('computador: una columna por ronda y el tercer puesto bajo la final', () => {
    const el = render().nativeElement as HTMLElement;
    const titles = [...el.querySelectorAll('.bracket__round > .bracket__title')].map((h) => h.textContent?.trim());
    expect(titles).toEqual(['Cuartos de final', 'Semifinal', 'Final']);
    expect(el.querySelector('.bracket__third .bracket__title')?.textContent?.trim()).toBe('Tercer puesto');
  });

  it('celular: pestañas por ronda; al elegir una se ven sus partidas', () => {
    const fixture = render();
    const el = fixture.nativeElement as HTMLElement;
    const tabs = [...el.querySelectorAll<HTMLButtonElement>('.by-round__tabs button')];
    expect(tabs.map((t) => t.textContent?.trim())).toEqual(['Cuartos de final', 'Semifinal', 'Tercer puesto', 'Final']);
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');
    expect(el.querySelectorAll('.by-round__list app-match-card')).toHaveLength(2);

    tabs[3].click();
    fixture.detectChanges();
    const list = el.querySelector('.by-round__list')!;
    expect(list.querySelectorAll('app-match-card')).toHaveLength(1);
    expect(list.textContent).toContain('Ganador P3');
  });

  it('marca "Directo" a quien pasó por bye a semifinales y muestra "por definir" en cursiva', () => {
    const fixture = render();
    const el = fixture.nativeElement as HTMLElement;
    (el.querySelectorAll<HTMLButtonElement>('.by-round__tabs button')[1]).click();
    fixture.detectChanges();
    const semis = el.querySelector('.by-round__list')!;
    expect(semis.querySelectorAll('.match__direct')).toHaveLength(2); // José y Martín
    expect(semis.querySelectorAll('.is-pending')).toHaveLength(2); // Ganador P1 / P2
  });
});
