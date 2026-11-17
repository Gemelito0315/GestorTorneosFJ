/**
 * Tests de la posición final / fase alcanzada (sin base de datos).
 */
import { buildFixture } from './build-fixture.js';
import { computePlacements } from './placement.js';
import { seededRng } from './random.js';
import { entrants, koMatches, planToState, play, playPhase, sync, template, tick } from './state-testing.js';
import { type StateInput, computeTournamentState } from './tournament-state.js';

const placements = (s: StateInput) => computePlacements(s, computeTournamentState(s));
const of = (s: StateInput, id: number) => placements(s).get(id)!;

describe('posición final: grupos + eliminación (16 jugadores, cuartos)', () => {
  const setup = () => planToState(buildFixture(template('grupos-eliminacion'), entrants(16), seededRng(7)));

  it('sin terminar los grupos todos siguen "en competencia" en la fase de grupos', () => {
    const s = setup();
    const p = of(s, 1);
    expect(p).toMatchObject({ kind: 'EN_COMPETENCIA', decided: false, label: 'En competencia · Fase de grupos', rank: null });
  });

  it('al terminar los grupos: los eliminados ya tienen su lugar y los clasificados siguen en cuartos', () => {
    const s = setup();
    playPhase(s, 1); // gana siempre el de menor id
    const group = s.phases[0].groups[0];
    const [first, , third, fourth] = [...group.playerIds].sort((a, b) => a - b);
    expect(of(s, first)).toMatchObject({ kind: 'EN_COMPETENCIA', label: 'En competencia · Cuartos de final' });
    expect(of(s, third)).toMatchObject({
      kind: 'ELIMINADO',
      decided: true,
      rank: null,
      position: 3,
      groupName: group.name,
      label: `Fase de grupos · 3º ${group.name}`,
    });
    expect(of(s, fourth).position).toBe(4);
  });

  it('torneo completo: campeón, subcampeón, semifinal (3) y cuartos (5)', () => {
    const s = setup();
    playPhase(s, 1);
    playPhase(s, 2); // cuartos
    const semis = koMatches(s).filter((m) => m.roundName === 'Semifinal');
    const quarters = koMatches(s).filter((m) => m.roundName === 'Cuartos de final');
    playPhase(s, 2); // semis
    const final = koMatches(s).find((m) => m.roundName === 'Final')!;
    playPhase(s, 2); // final

    const loserOf = (m: (typeof semis)[number]) => (m.winnerId === m.playerAId ? m.playerBId! : m.playerAId!);
    expect(of(s, 1)).toMatchObject({ kind: 'CAMPEON', rank: 1, decided: true, label: 'Campeón', roundName: 'Final' });
    expect(of(s, loserOf(final))).toMatchObject({ kind: 'SUBCAMPEON', rank: 2, label: 'Subcampeón' });
    for (const m of semis) expect(of(s, loserOf(m))).toMatchObject({ kind: 'ELIMINADO', rank: 3, label: 'Semifinal' });
    for (const m of quarters) expect(of(s, loserOf(m))).toMatchObject({ kind: 'ELIMINADO', rank: 5, label: 'Cuartos de final' });
    expect(placements(s).size).toBe(16);
  });

  it('retiro con la eliminación empezada: pierde la semifinal por retiro → RETIRADO, conserva el puesto 3', () => {
    const s = setup();
    playPhase(s, 1);
    playPhase(s, 2); // cuartos
    const [semi] = koMatches(s).filter((m) => m.roundName === 'Semifinal');
    const other = koMatches(s).filter((m) => m.roundName === 'Semifinal')[1];
    play(other, Math.min(other.playerAId!, other.playerBId!)); // la eliminación ya empezó
    const retired = semi.playerAId!;
    Object.assign(s.enrollments.find((e) => e.playerId === retired)!, { withdrawn: true, withdrawnAt: tick() });
    sync(s);
    expect(semi).toMatchObject({ outcome: 'RETIRO', isAutomatic: true });
    expect(of(s, retired)).toMatchObject({ kind: 'RETIRADO', rank: 3, decided: true, withdrawn: true, label: 'Retirado · Semifinal' });
  });

  it('retiro durante los grupos: RETIRADO en la fase de grupos', () => {
    const s = setup();
    const retired = s.phases[0].groups[0].playerIds[0];
    Object.assign(s.enrollments.find((e) => e.playerId === retired)!, { withdrawn: true, withdrawnAt: tick() });
    sync(s);
    playPhase(s, 1);
    expect(of(s, retired)).toMatchObject({ kind: 'RETIRADO', decided: true, withdrawn: true, label: 'Retirado · Fase de grupos' });
  });
});

describe('posición final: liga + final four (tercer puesto)', () => {
  const setup = () => planToState(buildFixture(template('liga-final-four'), entrants(6), seededRng(3)));

  it('tercer y cuarto puesto salen del partido por el tercer puesto; 5º y 6º eliminados en la liga', () => {
    const s = setup();
    playPhase(s, 1);
    expect(of(s, 5)).toMatchObject({ kind: 'ELIMINADO', label: 'Liga · 5º', position: 5, groupName: null });
    playPhase(s, 2); // semifinales
    expect(of(s, 3)).toMatchObject({ kind: 'EN_COMPETENCIA', label: 'En competencia · Tercer puesto' });
    playPhase(s, 2); // final y tercer puesto
    expect(of(s, 1)).toMatchObject({ kind: 'CAMPEON', rank: 1 });
    expect(of(s, 2)).toMatchObject({ kind: 'SUBCAMPEON', rank: 2 });
    expect(of(s, 3)).toMatchObject({ kind: 'TERCERO', rank: 3, label: 'Tercer puesto' });
    expect(of(s, 4)).toMatchObject({ kind: 'CUARTO', rank: 4, label: 'Cuarto puesto' });
    expect(of(s, 6)).toMatchObject({ kind: 'ELIMINADO', rank: null, label: 'Liga · 6º' });
  });
});

describe('posición final: liga como única fase', () => {
  it('la posición de la tabla es el puesto final (1º campeón)', () => {
    const s = planToState(buildFixture(template('liga'), entrants(5), seededRng(1)));
    playPhase(s, 1);
    expect(of(s, 1)).toMatchObject({ kind: 'CAMPEON', rank: 1 });
    expect(of(s, 2)).toMatchObject({ kind: 'SUBCAMPEON', rank: 2 });
    expect(of(s, 3)).toMatchObject({ kind: 'TERCERO', rank: 3 });
    expect(of(s, 4)).toMatchObject({ kind: 'POSICION', rank: 4, label: '4º', decided: true });
  });

  it('mientras falten partidas nadie tiene puesto', () => {
    const s = planToState(buildFixture(template('liga'), entrants(5), seededRng(1)));
    play(s.matches[0], s.matches[0].playerAId!);
    sync(s);
    expect([...placements(s).values()].every((p) => p.kind === 'EN_COMPETENCIA')).toBe(true);
  });
});

describe('posición final: eliminación directa con byes', () => {
  it('6 jugadores: el que pasa con bye y pierde la semifinal queda 3º', () => {
    const s = planToState(buildFixture(template('eliminacion-directa'), entrants(6), seededRng(2)));
    const ko = () => s.matches.filter((m) => m.phaseId === 1);
    for (let i = 0; i < 3; i++) {
      for (const m of ko()) if (m.status !== 'FINALIZADA' && m.playerAId && m.playerBId) play(m, Math.max(m.playerAId, m.playerBId));
      sync(s);
    }
    const final = ko().find((m) => m.roundName === 'Final')!;
    expect(final.status).toBe('FINALIZADA');
    const champion = final.winnerId!;
    expect(of(s, champion).kind).toBe('CAMPEON');
    const ranks = [...placements(s).values()].map((p) => p.rank!).sort((a, b) => a - b);
    expect(ranks).toEqual([1, 2, 3, 3, 5, 5]);
  });
});
