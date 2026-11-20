import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { OverallStandingRow, TournamentPhase } from '../../../core/api/api.types';
import { standing } from '../../matches/testing';
import { OverallStandingsCard } from './overall-standings-card';
import { PhaseView } from './phase-view';

const row = (id: number, name: string, over: Partial<OverallStandingRow> = {}): OverallStandingRow => ({
  ...standing(id, name, { played: 2, innings: 40, caromsFor: 30, average: 0.75, highRun: 5 }),
  groupId: 1,
  groupName: 'Grupo A',
  groupPosition: 1,
  seed: null,
  ...over,
});

function renderCard(rows: OverallStandingRow[], criteria = 'Puntos › Promedio general') {
  TestBed.configureTestingModule({ providers: [provideRouter([])] });
  const fixture = TestBed.createComponent(OverallStandingsCard);
  fixture.componentRef.setInput('rows', rows);
  fixture.componentRef.setInput('criteria', criteria);
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

describe('OverallStandingsCard (tabla general)', () => {
  it('muestra los criterios del formato, Pts/Prom/MS y el grupo de cada jugador', () => {
    const el = renderCard([
      row(1, 'José', { position: 1, points: 4, qualification: 'DIRECTO', qualificationConfirmed: true }),
      row(2, 'Martín', { position: 2, points: 2, groupName: 'Grupo B', groupPosition: 2, qualification: 'DIRECTO' }),
      row(3, 'Andrés', { position: 3, groupPosition: 3 }),
    ]);
    expect(el.querySelector('.overall__subtitle')?.textContent).toContain('Primero los clasificados');
    expect(el.querySelector('.overall__subtitle')?.textContent).toContain('Criterios: Puntos › Promedio general');
    const rows = [...el.querySelectorAll('tbody tr')];
    expect(rows.map((r) => r.className)).toEqual(['q-ok', 'q-maybe', 'out']);
    // En celular el grupo va debajo del nombre (la columna Grupo se oculta)
    expect(rows[1].querySelector('.overall__group-sm')?.textContent).toContain('Grupo B · 2º');
    expect(rows[0].querySelector('td.numeric.strong')?.textContent?.trim()).toBe('4');
    expect(rows[0].textContent).toContain('0,750');
  });

  it('mismas columnas que la tabla del grupo, con Ent. serie y Prom. part.; nunca Dif.', () => {
    const el = renderCard([row(1, 'José', { highRunInning: 3, bestMatchAverage: 1.25, caromDiff: 8 })], 'Puntos › Diferencia de carambolas');
    const heads = [...el.querySelectorAll('thead th')].map((th) => th.textContent?.trim());
    expect(heads).toEqual(['#', 'Jugador', 'Grupo', 'PJ', 'PG', 'PE', 'PP', 'Serie', 'Ent. serie', 'Car.', 'Ent.', 'Prom. part.', 'Prom. gral', 'Pts']);
    const cells = [...el.querySelectorAll('tbody td')].map((td) => td.textContent?.trim());
    expect(cells.slice(7)).toEqual(['5', '3', '30', '40', '1,250', '0,750', '0']);
  });

  it('la franja de clasificados es continua: muestra las filas en el orden del backend (clasificados primero)', () => {
    const el = renderCard([
      row(1, 'José', { position: 1, seed: 1, qualification: 'DIRECTO', qualificationConfirmed: true }),
      row(2, 'Martín', { position: 2, seed: 2, groupPosition: 2, qualification: 'DIRECTO', qualificationConfirmed: true, points: 0 }),
      row(3, 'Andrés', { position: 3, groupPosition: 3, points: 4 }),
    ]);
    expect([...el.querySelectorAll('tbody tr')].map((r) => r.className)).toEqual(['q-ok', 'q-ok', 'out']);
  });

  it('sin cuadro RANKED no hay siembra ni nota de siembra', () => {
    const el = renderCard([row(1, 'José')]);
    expect(el.querySelector('.badge--info')).toBeNull();
    expect(el.querySelector('.overall__rule-note')).toBeNull();
  });

  it('con siembra muestra #k y la nota "primero los 1º de grupo"', () => {
    const el = renderCard([row(1, 'José', { seed: 1 }), row(2, 'Martín', { seed: 2, groupPosition: 2 })]);
    expect([...el.querySelectorAll('.badge--info')].map((b) => b.textContent?.trim())).toEqual(['#1', '#2']);
    expect(el.querySelector('.overall__rule-note')?.textContent).toContain('primero los 1º de grupo');
  });

  it('en celular solo quedan #, Jugador, Prom. gral y Pts (el resto lleva la clase md)', () => {
    const el = renderCard([row(1, 'José', { observation: 'Ronda de ajuste' })]);
    const visible = [...el.querySelectorAll('thead th:not(.md)')].map((th) => th.textContent?.trim());
    expect(visible).toEqual(['#', 'Jugador', 'Prom. gral', 'Pts']);
    const cells = [...el.querySelectorAll('tbody tr:first-child td:not(.md)')];
    expect(cells).toHaveLength(4);
  });

  it('OBSERVACIÓN: columna en pantallas anchas y junto al grupo en el celular', () => {
    const el = renderCard([row(1, 'José', { observation: 'Ronda de ajuste' }), row(2, 'Martín')]);
    const heads = [...el.querySelectorAll('thead th')].map((th) => th.textContent?.trim());
    expect(heads.at(-1)).toBe('Observación');
    const [first, second] = [...el.querySelectorAll('tbody tr')];
    expect(first.querySelector('.overall__group-sm')?.textContent).toContain('Ronda de ajuste');
    expect(first.querySelector('td:last-child')?.textContent?.trim()).toBe('Ronda de ajuste');
    expect(second.querySelector('td:last-child')?.textContent?.trim()).toBe('');
  });

  it('un empate sin resolver se marca con "="', () => {
    const el = renderCard([row(1, 'José', { tieUnresolved: true }), row(2, 'Martín', { tieUnresolved: true })]);
    expect(el.querySelectorAll('.tie')).toHaveLength(2);
  });
});

describe('PhaseView: Por grupos / Tabla general', () => {
  const phase = (): TournamentPhase => ({
    id: 1, order: 1, name: 'Fase de grupos', type: 'GRUPOS',
    settings: { rules: { distance: 30, inningsLimit: 50, allowDraws: true, handicap: false, points: { win: 2, draw: 1, loss: 0 }, tiebreakers: ['HEAD_TO_HEAD', 'HIGH_RUN'] } },
    groups: [
      { id: 1, name: 'Grupo A', complete: true, players: [], standings: [standing(1, 'José')] },
      { id: 2, name: 'Grupo B', complete: true, players: [], standings: [standing(2, 'Martín')] },
    ],
    overallStandings: [row(1, 'José'), row(2, 'Martín', { groupName: 'Grupo B' })],
    matches: [],
    rounds: [],
  }) as TournamentPhase;

  it('cambia a la tabla general; los criterios ponen Puntos primero y omiten el enfrentamiento directo', () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(PhaseView);
    fixture.componentRef.setInput('phase', phase());
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelectorAll('app-group-card')).toHaveLength(2);

    const toggle = [...el.querySelectorAll('.segmented__btn')].find((b) => b.textContent?.includes('Tabla general')) as HTMLButtonElement;
    toggle.click();
    fixture.detectChanges();
    expect(el.querySelector('app-group-card')).toBeNull();
    expect(el.querySelector('.overall__subtitle')?.textContent).toContain('Criterios: Puntos › Mayor serie');
    expect(el.querySelector('.overall__subtitle')?.textContent).not.toContain('Enfrentamiento');
    expect(el.textContent).not.toContain('Dif.');
  });

  it('aunque el formato desempate por diferencia de carambolas, no hay columna Dif.', () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(PhaseView);
    const p = phase();
    p.settings.rules!.tiebreakers = ['POINTS', 'CAROM_DIFFERENCE'];
    fixture.componentRef.setInput('phase', p);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).not.toContain('Dif.');
  });
});
