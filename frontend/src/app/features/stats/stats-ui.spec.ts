import type { Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { type HistoryItem, type PlayerTournament, endingLabel, placementText, positiveInt, stageText } from './stats-api';
import { AverageChart } from './ui/average-chart';
import { MatchHistoryList } from './ui/match-history-list';
import { TournamentResults } from './ui/tournament-results';

const text = (el: Element) => el.textContent?.replace(/\s+/g, ' ') ?? '';

const item = (over: Partial<HistoryItem> = {}): HistoryItem => ({
  matchId: 1,
  playedAt: '2026-11-17T22:00:00Z',
  tournament: { id: 6, name: 'Copa Demo' },
  phaseName: 'Fase final',
  roundName: 'Semifinal',
  groupName: null,
  opponent: { id: 10, name: 'Óscar Muñoz', city: 'Medellín', photoUrl: null },
  result: 'G',
  ending: 'NORMAL',
  note: null,
  caromsFor: 30,
  caromsAgainst: 20,
  innings: 25,
  average: 1.2,
  highRun: 6,
  highRunInning: 4,
  advantageFor: 0,
  advantageAgainst: 0,
  tiebreakFor: null,
  tiebreakAgainst: null,
  ...over,
});

function render<T>(component: Type<T>, inputs: Record<string, unknown>) {
  TestBed.configureTestingModule({ providers: [provideRouter([])] });
  const fixture = TestBed.createComponent(component);
  for (const [k, v] of Object.entries(inputs)) fixture.componentRef.setInput(k, v);
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

describe('stats-api: ayudantes', () => {
  it('etiqueta de cómo terminó', () => {
    expect(endingLabel(item())).toBeNull();
    expect(endingLabel(item({ ending: 'WO' }))).toBe('W.O.');
    expect(endingLabel(item({ ending: 'RETIRO' }))).toBe('Retiro');
    expect(endingLabel(item({ ending: 'DESEMPATE', tiebreakFor: 2, tiebreakAgainst: 1 }))).toBe('Desempate 2–1');
  });

  it('fase, grupo y ronda; enteros de query params', () => {
    expect(stageText(item({ phaseName: 'Fase de grupos', groupName: 'Grupo B', roundName: 'Jornada 2' }))).toBe('Fase de grupos · Grupo B · Jornada 2');
    expect(positiveInt('3')).toBe(3);
    expect(positiveInt('-1')).toBeNull();
    expect(positiveInt('x')).toBeNull();
    expect(positiveInt(undefined)).toBeNull();
  });

  it('posición final o, sin fixture, según el estado', () => {
    expect(placementText({ placement: null, status: 'PROGRAMADO' })).toBe('Por jugar');
    expect(placementText({ placement: { label: 'Campeón' } as PlayerTournament['placement'], status: 'FINALIZADO' })).toBe('Campeón');
  });
});

describe('MatchHistoryList', () => {
  it('marcador con la ventaja del hándicap aparte, entradas, promedio, serie y rival con enlace', () => {
    const el = render(MatchHistoryList, { items: [item({ caromsFor: 12, caromsAgainst: 16, advantageFor: 5, result: 'G' })] });
    expect(text(el.querySelector('.item__score')!)).toContain('12 (+5) = 17 – 16');
    const nums = [...el.querySelectorAll('.item__nums dd')].map((d) => d.textContent?.trim());
    expect(nums).toEqual(['25', '1,200', '6 (ent. 4)']); // entradas, promedio, serie con su entrada
    expect(el.querySelector('.item__rival')?.getAttribute('href')).toBe('/jugadores/10');
    expect(el.querySelector('.badge')?.textContent).toContain('Ganó');
  });

  it('W.O. y retiro sin números (no cuentan para promedios); desempate con su marcador', () => {
    const el = render(MatchHistoryList, {
      items: [
        item({ matchId: 1, ending: 'WO', result: 'P', note: 'No se presentó', caromsFor: null, caromsAgainst: null, innings: null, average: null, highRun: null }),
        item({ matchId: 2, ending: 'RETIRO', result: 'G', note: null, caromsFor: null, caromsAgainst: null, innings: null, average: null, highRun: null }),
        item({ matchId: 3, ending: 'DESEMPATE', tiebreakFor: 2, tiebreakAgainst: 1 }),
      ],
    });
    const [wo, retiro, tie] = [...el.querySelectorAll('li')] as HTMLElement[];
    expect(text(wo)).toContain('W.O.');
    expect(text(wo)).toContain('No se presentó · no cuenta para promedios');
    expect(wo.querySelector('.item__nums')).toBeNull();
    expect(text(retiro)).toContain('Retiro');
    expect(text(retiro)).toContain('Sin números');
    expect(text(tie)).toContain('Desempate 2–1');
  });

  it('resultado viejo sin la entrada de la serie: solo la serie', () => {
    const el = render(MatchHistoryList, { items: [item({ highRunInning: null })] });
    expect([...el.querySelectorAll('.item__nums dd')].map((d) => text(d).trim())[2]).toBe('6');
  });
});

describe('TournamentResults', () => {
  it('muestra la posición final con trofeo en el podio y el torneo enlazado', () => {
    const stats = { played: 4, won: 4, drawn: 0, lost: 0, winRate: 100, playedWithStats: 4, caroms: 120, caromsAgainst: 80, innings: 100, average: 1.2, highRun: 8, highRunInning: 3, bestMatchAverage: 1.5 };
    const el = render(TournamentResults, {
      tournaments: [
        { id: 6, name: 'Copa Demo', status: 'FINALIZADO', startDate: '2026-11-15', endDate: null, stats, phases: [], bestMatch: null, highRunMatch: null,
          placement: { kind: 'CAMPEON', label: 'Campeón', rank: 1, decided: true, phaseName: 'Final', roundName: 'Final', groupName: null, position: null, withdrawn: false } },
        { id: 7, name: 'Relámpago', status: 'PROGRAMADO', startDate: '2026-12-01', endDate: null, stats: { ...stats, played: 0 }, phases: [], bestMatch: null, highRunMatch: null, placement: null },
      ],
    });
    const [first, second] = [...el.querySelectorAll('li')] as HTMLElement[];
    expect(first.querySelector('.badge')?.classList).toContain('badge--warning');
    expect(first.querySelector('app-icon')).not.toBeNull();
    expect(text(first)).toContain('Campeón');
    expect(text(first)).toContain('1,200');
    expect(text(first)).toContain('Prom. part.1,500');
    expect(text(first)).toContain('Serie8 (ent. 3)');
    expect(first.querySelector('a')?.getAttribute('href')).toBe('/torneos/6');
    expect(text(second)).toContain('Por jugar');
    expect(second.querySelector('dl')).toBeNull();
  });
});

describe('AverageChart', () => {
  const data = [
    { tournamentId: 1, name: 'Abierto 2024', startDate: '2024-03-10', average: 0.5, innings: 200 },
    { tournamentId: 2, name: 'Copa 2025', startDate: '2025-05-02', average: 0.75, innings: 180 },
    { tournamentId: 3, name: 'Nacional 2026', startDate: '2026-10-20', average: 0.6, innings: 150 },
  ];

  it('una línea con un punto por torneo, solo el último valor rotulado y una tabla accesible', () => {
    const el = render(AverageChart, { data });
    expect(el.querySelectorAll('.chart__dot')).toHaveLength(3);
    expect(el.querySelector('.chart__line')?.getAttribute('points')?.split(' ')).toHaveLength(3);
    expect([...el.querySelectorAll('.chart__value')].map((v) => v.textContent?.trim())).toEqual(['0,600']);
    expect(el.querySelectorAll('table tbody tr')).toHaveLength(3);
    expect(el.querySelector('svg')?.getAttribute('aria-label')).toContain('de 0,500 en Abierto 2024 a 0,600 en Nacional 2026');
  });

  it('el mayor promedio queda más arriba; tooltip al enfocar un punto', () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(AverageChart);
    fixture.componentRef.setInput('data', data);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const ys = [...el.querySelectorAll('.chart__dot')].map((d) => Number(d.getAttribute('cy')));
    expect(ys[1]).toBeLessThan(ys[2]);
    expect(ys[2]).toBeLessThan(ys[0]);

    el.querySelectorAll('.chart__dot')[1].dispatchEvent(new Event('focus'));
    fixture.detectChanges();
    const tip = el.querySelector('.chart__tooltip')!;
    expect(tip.querySelector('strong')?.textContent).toBe('Copa 2025');
    expect(text(tip)).toContain('Promedio 0,750');
    expect(text(tip)).toContain('180 entradas');
  });

  it('con un solo torneo: un punto, sin línea', () => {
    const el = render(AverageChart, { data: [data[0]] });
    expect(el.querySelectorAll('.chart__dot')).toHaveLength(1);
    expect(el.querySelector('.chart__line')).toBeNull();
  });
});
