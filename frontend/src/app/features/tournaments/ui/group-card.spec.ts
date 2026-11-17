import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { TournamentGroup } from '../../../core/api/api.types';
import { standing } from '../../matches/testing';
import { GroupCard } from './group-card';

function render(group: Partial<TournamentGroup>) {
  TestBed.configureTestingModule({ providers: [provideRouter([])] });
  const fixture = TestBed.createComponent(GroupCard);
  fixture.componentRef.setInput('group', { id: 1, name: 'Grupo A', complete: false, players: [], standings: [], ...group });
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

describe('GroupCard (tabla de posiciones)', () => {
  it('muestra puntos, partidas, promedio y mayor serie, y marca clasificados confirmados y provisionales', () => {
    const el = render({
      complete: false,
      standings: [
        standing(1, 'José', { position: 1, points: 4, played: 2, won: 2, innings: 40, caromsFor: 60, average: 1.5, highRun: 7, qualification: 'DIRECTO', qualificationConfirmed: true }),
        standing(2, 'Martín', { position: 2, points: 2, played: 2, qualification: 'DIRECTO' }),
        standing(3, 'Andrés', { position: 3, played: 2 }),
      ],
    });
    const rows = [...el.querySelectorAll('tbody tr')];
    expect(rows).toHaveLength(3);
    expect(rows[0].className).toBe('q-ok');
    expect(rows[1].className).toBe('q-maybe');
    expect(rows[2].className).toBe('');
    const first = [...rows[0].querySelectorAll('td')].map((td) => td.textContent?.trim());
    expect(first[2]).toBe('4'); // Pts
    expect(first.at(-2)).toBe('1,500'); // Prom
    expect(first.at(-1)).toBe('7'); // MS
    expect(el.querySelector('.group__legend')).not.toBeNull();
  });

  it('marca empates sin resolver, mejores terceros y retirados', () => {
    const el = render({
      complete: true,
      standings: [
        standing(1, 'José', { position: 1, tieUnresolved: true }),
        standing(2, 'Martín', { position: 2, tieUnresolved: true }),
        standing(3, 'Andrés', { position: 3, qualification: 'MEJOR_POSICION', qualificationConfirmed: true }),
        standing(4, 'Iván', { position: 4, eligible: false, withdrawn: true }),
      ],
    });
    expect(el.querySelectorAll('.tie')).toHaveLength(2);
    expect(el.textContent).toContain('Mejor 3º');
    const last = el.querySelectorAll('tbody tr')[3];
    expect(last.className).toBe('out');
    expect(last.textContent).toContain('Retirado');
    expect(last.querySelector('td')?.textContent?.trim()).toBe('–');
  });
});
