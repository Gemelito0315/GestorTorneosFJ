import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { TournamentGroup } from '../../../core/api/api.types';
import { standing } from '../../matches/testing';
import { GroupCard } from './group-card';

function render(group: Partial<TournamentGroup>, showDiff = false) {
  TestBed.configureTestingModule({ providers: [provideRouter([])] });
  const fixture = TestBed.createComponent(GroupCard);
  fixture.componentRef.setInput('group', { id: 1, name: 'Grupo A', complete: false, players: [], standings: [], ...group });
  fixture.componentRef.setInput('showDiff', showDiff);
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

describe('GroupCard (tabla de posiciones)', () => {
  it('columnas de las planillas: Serie, Ent. serie, Car., Ent., Prom. part., Prom. gral y Pts; marca clasificados', () => {
    const el = render({
      complete: false,
      standings: [
        standing(1, 'José', {
          position: 1, points: 4, played: 2, won: 2, innings: 40, caromsFor: 60, caromsAgainst: 45, caromDiff: 15, average: 1.5,
          highRun: 7, highRunInning: 12, bestMatchAverage: 1.8, qualification: 'DIRECTO', qualificationConfirmed: true,
        }),
        standing(2, 'Martín', { position: 2, points: 2, played: 2, qualification: 'DIRECTO' }),
        standing(3, 'Andrés', { position: 3, played: 2 }),
      ],
    });
    const rows = [...el.querySelectorAll('tbody tr')];
    expect(rows).toHaveLength(3);
    expect(rows[0].className).toBe('q-ok');
    expect(rows[1].className).toBe('q-maybe');
    expect(rows[2].className).toBe('');
    const heads = [...el.querySelectorAll('thead th')].map((th) => th.textContent?.trim());
    expect(heads).toEqual(['#', 'Jugador', 'PJ', 'PG', 'PE', 'PP', 'Serie', 'Ent. serie', 'Car.', 'Ent.', 'Prom. part.', 'Prom. gral', 'Pts']);
    const first = [...rows[0].querySelectorAll('td')].map((td) => td.textContent?.trim());
    expect(first.slice(6)).toEqual(['7', '12', '60', '40', '1,800', '1,500', '4']);
    // Las carambolas en contra no van en la tabla (solo en el perfil)
    expect(rows[0].textContent).not.toContain('45');
    // Sin partidas con números: guiones; sin dato de la entrada de la serie: guion
    const third = [...rows[2].querySelectorAll('td')].map((td) => td.textContent?.trim());
    expect(third.slice(6, 12)).toEqual(['–', '–', '0', '0', '–', '–']);
    expect(el.querySelector('.group__legend')).not.toBeNull();
  });

  it('en celular solo quedan #, Jugador, Serie, Prom. gral y Pts (el resto lleva la clase md)', () => {
    const el = render({ standings: [standing(1, 'José')] });
    const visible = [...el.querySelectorAll('thead th:not(.md)')].map((th) => th.textContent?.trim());
    expect(visible).toEqual(['#', 'Jugador', 'Serie', 'Prom. gral', 'Pts']);
  });

  it('columna Dif. (con signo) solo si el formato desempata por diferencia de carambolas', () => {
    const rows = [standing(1, 'José', { caromDiff: 15 }), standing(2, 'Martín', { caromDiff: -15 }), standing(3, 'Andrés')];
    expect(render({ standings: rows }).textContent).not.toContain('Dif.');
    TestBed.resetTestingModule();
    const el = render({ standings: rows }, true);
    const heads = [...el.querySelectorAll('thead th')].map((th) => th.textContent?.trim());
    expect(heads.slice(-2)).toEqual(['Dif.', 'Pts']);
    const diffs = [...el.querySelectorAll('tbody tr')].map((tr) => [...tr.querySelectorAll('td')].at(-2)?.textContent?.trim());
    expect(diffs).toEqual(['+15', '−15', '0']);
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

  it('OBSERVACIÓN: columna (desde 620 px de tarjeta) y, más angosta, debajo del nombre', () => {
    const el = render({
      complete: true,
      standings: [
        standing(1, 'José', { observation: 'Directo a ronda de 64' }),
        standing(2, 'Martín', { observation: 'Ronda de ajuste' }),
        standing(3, 'Andrés', { observation: 'Eliminado' }),
      ],
    });
    const heads = [...el.querySelectorAll('thead th')];
    expect(heads.at(-1)?.textContent?.trim()).toBe('Observación');
    expect(heads.at(-1)?.classList.contains('wide')).toBe(true);
    const rows = [...el.querySelectorAll('tbody tr')];
    expect(rows[0].querySelector('td:last-child')?.textContent?.trim()).toBe('Directo a ronda de 64');
    expect(rows[1].querySelector('.obs-inline')?.textContent?.trim()).toBe('Ronda de ajuste');
    expect(rows[1].querySelector('.badge--warning')).not.toBeNull();
    expect(rows[2].querySelector('.badge--neutral')?.textContent?.trim()).toBe('Eliminado');
  });

  it('sin observaciones no hay columna Observación', () => {
    expect(render({ standings: [standing(1, 'José')] }).textContent).not.toContain('Observación');
  });
});
