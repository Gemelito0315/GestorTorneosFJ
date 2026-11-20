/**
 * Check-in (bloque C1): el jugador AUSENTE ("No se presentó") en el motor, sin base de datos.
 */
import { buildFixture } from './build-fixture.js';
import { computePlacements } from './placement.js';
import { seededRng } from './random.js';
import { entrants, koMatches, pair, planToState, play, playPhase, sync, template, tick } from './state-testing.js';
import { type StateInput, computeTournamentState } from './tournament-state.js';

const setAbsent = (s: StateInput, id: number, absent = true) => {
  Object.assign(s.enrollments.find((e) => e.playerId === id)!, { absent });
  return sync(s);
};

describe('check-in: jugador ausente', () => {
  const setup = () => planToState(buildFixture(template('grupos-eliminacion'), entrants(16), seededRng(7)));

  it('en grupos: sus partidas las ganan los rivales por W.O. "No se presentó", va al final y no clasifica', () => {
    const s = setup();
    const groupA = s.phases[0].groups[0];
    const absent = Math.min(...groupA.playerIds);
    const mine = s.matches.filter((m) => m.groupId === groupA.id && pair(m).includes(absent));
    expect(mine.length).toBe(groupA.playerIds.length - 1);

    setAbsent(s, absent);
    for (const m of mine) {
      expect(m).toMatchObject({ status: 'FINALIZADA', outcome: 'WO', isAutomatic: true });
      expect(m.winnerId).not.toBe(absent);
    }
    const { computed } = playPhase(s, 1);
    const rows = computed.groups.get(groupA.id)!.rows;
    // Los W.O. cuentan para PJ/PP del ausente (decisión 3), sin carambolas ni entradas
    expect(rows.at(-1)).toMatchObject({
      playerId: absent, eligible: false, absent: true, withdrawn: false,
      played: mine.length, lost: mine.length, points: 0, caromsFor: 0, innings: 0, playedWithStats: 0,
    });
    expect(koMatches(s).some((m) => pair(m).includes(absent))).toBe(false);
  });

  it('la nota del W.O. dice quién no se presentó; si faltan los dos, nadie gana', () => {
    const s = setup();
    const groupA = s.phases[0].groups[0];
    const [a, b] = [...groupA.playerIds].sort((x, y) => x - y);
    const both = s.matches.find((m) => m.groupId === groupA.id && pair(m).includes(a) && pair(m).includes(b))!;
    const { computed } = setAbsent(s, a);
    expect(computed.matches.get(both.id)!.auto).toMatchObject({ outcome: 'WO', note: 'J1 no se presentó' });
    const after = setAbsent(s, b).computed;
    expect(after.matches.get(both.id)!.auto).toMatchObject({ outcome: 'WO', winnerSide: null });
    const note = after.matches.get(both.id)!.auto!.note;
    expect([`J${a} no se presentó y J${b} no se presentó`, `J${b} no se presentó y J${a} no se presentó`]).toContain(note);
    expect(both.winnerId).toBeNull();
  });

  it('si vuelve a quedar presente, los W.O. automáticos se deshacen y las partidas quedan por jugar', () => {
    const s = setup();
    const groupA = s.phases[0].groups[0];
    const absent = Math.min(...groupA.playerIds);
    const mine = s.matches.filter((m) => m.groupId === groupA.id && pair(m).includes(absent));
    setAbsent(s, absent);
    setAbsent(s, absent, false);
    for (const m of mine) expect(m).toMatchObject({ status: 'PENDIENTE', outcome: null, isAutomatic: false, winnerId: null });
  });

  it('un retiro manda sobre la ausencia: la partida queda como RETIRO', () => {
    const s = setup();
    const groupA = s.phases[0].groups[0];
    const id = Math.min(...groupA.playerIds);
    Object.assign(s.enrollments.find((e) => e.playerId === id)!, { absent: true, withdrawn: true, withdrawnAt: tick() });
    sync(s);
    const mine = s.matches.filter((m) => m.groupId === groupA.id && pair(m).includes(id));
    expect(mine.every((m) => m.outcome === 'RETIRO')).toBe(true);
  });

  it('posición final "No se presentó", esté o no en un grupo', () => {
    const s = setup();
    const groupA = s.phases[0].groups[0];
    const inGroup = Math.min(...groupA.playerIds);
    setAbsent(s, inGroup);
    // Un ausente marcado antes del sorteo (inscrito pero sin grupo)
    s.enrollments.push({ playerId: 99, name: 'J99', seed: null, withdrawn: false, absent: true });
    const placements = computePlacements(s, computeTournamentState(s));
    expect(placements.get(inGroup)).toMatchObject({ kind: 'NO_SE_PRESENTO', label: 'No se presentó', decided: true, rank: null, groupName: groupA.name });
    expect(placements.get(99)).toMatchObject({ kind: 'NO_SE_PRESENTO', groupName: null });
  });

  it('en una eliminación directa: el rival del ausente avanza por W.O.', () => {
    const s = planToState(buildFixture(template('eliminacion-directa'), entrants(8), seededRng(3)));
    const ko = s.matches.filter((m) => m.phaseId === 1).sort((x, y) => x.order! - y.order!);
    const first = ko[0];
    const [a, b] = pair(first) as number[];
    setAbsent(s, a);
    expect(first).toMatchObject({ status: 'FINALIZADA', outcome: 'WO', isAutomatic: true, winnerId: b });
    // Con el resultado del otro lado de la llave, la semifinal ya tiene a su jugador
    const semi = ko.find((m) => m.slots.some((sl) => sl.sourceMatchId === first.id))!;
    expect(pair(semi)).toContain(b);
  });

  it('marcar ausente a quien ya jugó no cambia lo jugado (la regla de "ya jugó" la pone el servicio)', () => {
    const s = setup();
    const groupA = s.phases[0].groups[0];
    const id = Math.min(...groupA.playerIds);
    const mine = s.matches.filter((m) => m.groupId === groupA.id && pair(m).includes(id));
    play(mine[0], id);
    setAbsent(s, id);
    expect(mine[0]).toMatchObject({ outcome: 'NORMAL', isAutomatic: false, winnerId: id });
  });
});
