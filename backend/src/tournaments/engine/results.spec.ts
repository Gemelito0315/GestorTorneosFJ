/**
 * Tests de resultados, tablas de posiciones y avance del torneo (sin base de datos).
 */
import { type EnrolledEntrant, type FixturePlan, buildFixture } from './build-fixture.js';
import type { Tiebreaker, TournamentConfig } from './config.types.js';
import { type MatchRulesContext, type ResultInput, evaluateResult, matchContext } from './match-result.js';
import { seededRng } from './random.js';
import { type StandingMatch, type StandingMember, computeGroupStandings, manualOrderLookup } from './standings.js';
import { TOURNAMENT_TEMPLATES } from './templates.js';
import {
  type StateInput,
  type StateMatch,
  applySyncPlan,
  computeTournamentState,
  planSync,
} from './tournament-state.js';

// ═══════════════════════════ Validación de resultados ═══════════════════════════

const ctx = (over: Partial<MatchRulesContext> = {}): MatchRulesContext => ({
  targetA: 30,
  targetB: 30,
  inningsLimit: 50,
  allowDraws: true,
  ...over,
});
const res = (over: Partial<ResultInput> = {}): ResultInput => ({
  caromsA: 30, caromsB: 20, innings: 40, highRunA: 5, highRunB: 4, ...over,
});
const fields = (r: ReturnType<typeof evaluateResult>) => r.errors.map((e) => e.field);

describe('evaluateResult: distancia y validaciones', () => {
  it('gana quien llega a la distancia', () => {
    const r = evaluateResult(res(), ctx());
    expect(r).toMatchObject({ valid: true, winnerSide: 'A', decidedBy: 'DISTANCIA' });
  });

  it('no se puede pasar de la distancia', () => {
    expect(fields(evaluateResult(res({ caromsA: 31 }), ctx()))).toEqual(['caromsA']);
  });

  it('valores negativos o con decimales son inválidos', () => {
    expect(fields(evaluateResult(res({ caromsB: -1, innings: 2.5 }), ctx()))).toEqual(['caromsB', 'innings']);
  });

  it('la mayor serie no supera las carambolas ni puede ser menor que el promedio por entrada', () => {
    expect(fields(evaluateResult(res({ highRunB: 21 }), ctx()))).toEqual(['highRunB']);
    // 30 carambolas en 10 entradas: la mayor serie es al menos 3
    expect(fields(evaluateResult(res({ innings: 10, highRunA: 2 }), ctx()))).toEqual(['highRunA']);
    // con carambolas, la mayor serie es al menos 1
    expect(fields(evaluateResult(res({ highRunB: 0 }), ctx()))).toEqual(['highRunB']);
  });

  it('una partida sin terminar (nadie llegó y no se llegó al límite) se rechaza', () => {
    const r = evaluateResult(res({ caromsA: 25, highRunA: 5 }), ctx());
    expect(r.valid).toBe(false);
    expect(fields(r)).toEqual(['result']);
    expect(evaluateResult(res({ caromsA: 25 }), ctx({ inningsLimit: null })).valid).toBe(false);
  });

  it('no se puede superar el límite de entradas', () => {
    expect(fields(evaluateResult(res({ innings: 51 }), ctx()))).toContain('innings');
  });

  it('al llegar al límite de entradas gana quien tiene más carambolas', () => {
    const r = evaluateResult(res({ caromsA: 22, caromsB: 25, innings: 50 }), ctx());
    expect(r).toMatchObject({ valid: true, winnerSide: 'B', decidedBy: 'LIMITE_ENTRADAS' });
  });
});

describe('evaluateResult: empates y desempate', () => {
  it('si los dos llegan a la distancia (entrada de igualación) es empate', () => {
    const r = evaluateResult(res({ caromsB: 30 }), ctx());
    expect(r).toMatchObject({ valid: true, winnerSide: null, decidedBy: 'EMPATE' });
  });

  it('igualados al límite de entradas con empate permitido → empate', () => {
    const r = evaluateResult(res({ caromsA: 20, caromsB: 20, innings: 50 }), ctx());
    expect(r).toMatchObject({ valid: true, winnerSide: null, decidedBy: 'EMPATE' });
  });

  it('sin empate permitido el desempate es obligatorio y decide el ganador', () => {
    const noDraw = ctx({ allowDraws: false });
    const tied = res({ caromsA: 20, caromsB: 20, innings: 50 });
    const missing = evaluateResult(tied, noDraw);
    expect(missing.valid).toBe(false);
    expect(missing.needsTiebreak).toBe(true);
    expect(fields(missing)).toEqual(['tiebreakA', 'tiebreakB']);

    expect(evaluateResult({ ...tied, tiebreakA: 1, tiebreakB: 1 }, noDraw).valid).toBe(false);
    expect(evaluateResult({ ...tied, tiebreakA: 1, tiebreakB: 2 }, noDraw)).toMatchObject({
      valid: true,
      winnerSide: 'B',
      decidedBy: 'DESEMPATE',
    });
  });

  it('no se aceptan tiros de desempate si no hay empate, ni si la fase permite empatar', () => {
    expect(evaluateResult(res({ tiebreakA: 2, tiebreakB: 1 }), ctx({ allowDraws: false })).valid).toBe(false);
    const tied = res({ caromsA: 20, caromsB: 20, innings: 50, tiebreakA: 2, tiebreakB: 1 });
    expect(evaluateResult(tied, ctx()).valid).toBe(false);
  });
});

describe('evaluateResult: hándicap (ventaja inicial)', () => {
  // A juega a 20 y B a 15 → B arranca con 5 de ventaja
  const handicap = (over: Partial<MatchRulesContext> = {}) =>
    matchContext({ distance: 30, handicap: true, inningsLimit: 50, allowDraws: true, ...over }, 20, 15);

  it('la distancia de cada jugador es la propia y la ventaja = distancia más alta − la propia', () => {
    const r = evaluateResult(res({ caromsA: 20, caromsB: 10, highRunB: 3 }), handicap());
    expect(r).toMatchObject({ advantageA: 0, advantageB: 5, scoreA: 20, scoreB: 15, winnerSide: 'A' });
  });

  it('cada jugador no puede pasar de SU distancia', () => {
    expect(fields(evaluateResult(res({ caromsA: 20, caromsB: 16 }), handicap()))).toEqual(['caromsB']);
  });

  it('gana el primero que llega a su distancia aunque el otro tenga más carambolas', () => {
    const r = evaluateResult(res({ caromsA: 19, caromsB: 15, highRunA: 4, highRunB: 3 }), handicap());
    expect(r).toMatchObject({ valid: true, winnerSide: 'B', decidedBy: 'DISTANCIA' });
  });

  it('ejemplo del límite de entradas: A 16, B 12 + 5 = 17 → gana B', () => {
    const r = evaluateResult(res({ caromsA: 16, caromsB: 12, innings: 50, highRunA: 3, highRunB: 2 }), handicap());
    expect(r).toMatchObject({ valid: true, scoreA: 16, scoreB: 17, winnerSide: 'B', decidedBy: 'LIMITE_ENTRADAS' });
  });

  it('puntajes iguales al límite (17 vs 12 + 5): empate, o desempate obligatorio si la fase no admite empate', () => {
    const tied = res({ caromsA: 17, caromsB: 12, innings: 50, highRunA: 3, highRunB: 2 });
    expect(evaluateResult(tied, handicap())).toMatchObject({ valid: true, winnerSide: null, decidedBy: 'EMPATE' });
    const noDraw = evaluateResult(tied, handicap({ allowDraws: false }));
    expect(noDraw).toMatchObject({ valid: false, needsTiebreak: true });
    expect(evaluateResult({ ...tied, tiebreakA: 3, tiebreakB: 1 }, handicap({ allowDraws: false }))).toMatchObject({
      valid: true,
      winnerSide: 'A',
      decidedBy: 'DESEMPATE',
    });
  });

  it('sin hándicap en la fase se usa la distancia de la fase y no hay ventaja', () => {
    const c = matchContext({ distance: 30, handicap: false, inningsLimit: 50, allowDraws: true }, 20, 15);
    expect(c).toMatchObject({ targetA: 30, targetB: 30 });
  });
});

// ═══════════════════════════ Tablas de posiciones ═══════════════════════════

const POINTS = { win: 2, draw: 1, loss: 0 };
const members = (n: number, withdrawn: number[] = []): StandingMember[] =>
  Array.from({ length: n }, (_, i) => ({ playerId: i + 1, name: `J${i + 1}`, seed: null, withdrawn: withdrawn.includes(i + 1) }));

/** Partida terminada: 'A' / 'B' gana, 'D' empate. Números por defecto: 30-20 (o 25-25) en 30 entradas. */
function g(a: number, b: number, w: 'A' | 'B' | 'D', o: Partial<StandingMatch> = {}): StandingMatch {
  const caromsA = w === 'A' ? 30 : w === 'D' ? 25 : 20;
  const caromsB = w === 'B' ? 30 : w === 'D' ? 25 : 20;
  return {
    playerAId: a, playerBId: b, outcome: 'NORMAL', winnerId: w === 'A' ? a : w === 'B' ? b : null,
    caromsA, caromsB, innings: 30, highRunA: 5, highRunB: 5, ...o,
  };
}
const standings = (n: number, finished: StandingMatch[], tiebreakers: Tiebreaker[], extra: { withdrawn?: number[]; manual?: number[][] } = {}) =>
  computeGroupStandings({
    members: members(n, extra.withdrawn),
    finished,
    totalMatches: (n * (n - 1)) / 2,
    points: POINTS,
    tiebreakers,
    manual: manualOrderLookup(extra.manual ?? []),
  });
const order = (s: ReturnType<typeof standings>) => s.rows.map((r) => r.playerId);

// Triángulo: 1 le gana a 2, 2 a 3 y 3 a 1 → los tres con 2 puntos
const cycle = (o: [Partial<StandingMatch>, Partial<StandingMatch>, Partial<StandingMatch>] = [{}, {}, {}]) => [
  g(1, 2, 'A', o[0]),
  g(2, 3, 'A', o[1]),
  g(3, 1, 'A', o[2]),
];

describe('tabla de posiciones', () => {
  it('calcula PJ, PG, PE, PP, puntos, carambolas, entradas, promedio y mayor serie', () => {
    const s = standings(3, [g(1, 2, 'A', { highRunA: 9 }), g(1, 3, 'D'), g(2, 3, 'B')], ['POINTS']);
    expect(s.complete).toBe(true);
    expect(s.rows[0]).toMatchObject({
      playerId: 1, position: 1, played: 2, won: 1, drawn: 1, lost: 0, points: 3,
      caromsFor: 55, caromsAgainst: 45, caromDiff: 10, innings: 60, average: 0.917, highRun: 9,
    });
  });

  it('POINTS siempre es el primer criterio', () => {
    expect(order(standings(3, [g(1, 2, 'B'), g(1, 3, 'B'), g(2, 3, 'B')], ['HIGH_RUN']))).toEqual([3, 2, 1]);
  });

  it('WINS: a igualdad de puntos, más partidas ganadas', () => {
    // 1 empata las tres (3 pts, 0 PG); 2, 3 y 4 hacen 3 pts con 1 PG
    const s = standings(4, [g(1, 2, 'D'), g(1, 3, 'D'), g(1, 4, 'D'), g(2, 3, 'A'), g(3, 4, 'A'), g(4, 2, 'A')], ['POINTS', 'WINS']);
    expect(s.rows.at(-1)!.playerId).toBe(1);
  });

  it('HEAD_TO_HEAD entre dos: manda el resultado directo aunque el promedio diga otra cosa', () => {
    // 1 y 2 con 4 pts (1 le ganó a 2); 3 y 4 con 2 pts (4 le ganó a 3)
    const s = standings(
      4,
      [g(1, 2, 'A', { innings: 50 }), g(1, 3, 'B'), g(1, 4, 'A'), g(2, 3, 'A', { innings: 10 }), g(2, 4, 'A', { innings: 10 }), g(3, 4, 'B')],
      ['POINTS', 'HEAD_TO_HEAD', 'GENERAL_AVERAGE'],
    );
    expect(order(s)).toEqual([1, 2, 4, 3]);
  });

  it('HEAD_TO_HEAD entre tres: mini-tabla con las partidas entre ellos', () => {
    // 1, 2 y 3 terminan con 5 pts. Entre ellos: 1 le gana a 2 y empata con 3; 2 le gana a 3 → 1 (3), 2 (2), 3 (1).
    const finished = [
      g(1, 2, 'A'), g(1, 3, 'D'), g(2, 3, 'A'),
      g(1, 4, 'B'), g(2, 4, 'D'), g(3, 4, 'A'),
      g(1, 5, 'A'), g(2, 5, 'A'), g(3, 5, 'A', { innings: 5 }), g(4, 5, 'B'),
    ];
    const s = standings(5, finished, ['POINTS', 'HEAD_TO_HEAD', 'GENERAL_AVERAGE']);
    expect(s.rows.slice(0, 3).map((r) => r.points)).toEqual([5, 5, 5]);
    expect(order(s)).toEqual([1, 2, 3, 4, 5]);
  });

  it('GENERAL_AVERAGE: carambolas ÷ entradas', () => {
    // promedios: 1 → 50/50 = 1, 2 → 50/60, 3 → 50/70
    const s = standings(3, cycle([{ innings: 20 }, { innings: 40 }, { innings: 30 }]), ['POINTS', 'GENERAL_AVERAGE']);
    expect(order(s)).toEqual([1, 2, 3]);
  });

  it('HIGH_RUN: mayor serie', () => {
    const s = standings(3, cycle([{ highRunB: 9 }, {}, { highRunA: 7 }]), ['POINTS', 'HIGH_RUN']);
    expect(order(s)).toEqual([2, 3, 1]);
  });

  it('CAROM_DIFFERENCE: carambolas a favor − en contra', () => {
    // 1: +20 −0... los perdedores hacen menos o más carambolas
    const s = standings(3, cycle([{ caromsB: 10 }, { caromsB: 25 }, { caromsB: 20 }]), ['POINTS', 'CAROM_DIFFERENCE']);
    // dif: 1 → (30−10) + (20−30) = +10; 2 → (10−30) + (30−25) = −15; 3 → (25−30) + (30−20) = +5
    expect(order(s)).toEqual([1, 3, 2]);
  });

  it('W.O.: suma puntos y partidas, pero no carambolas, entradas, promedio ni mayor serie', () => {
    const wo: StandingMatch = { ...g(1, 2, 'A'), outcome: 'WO', caromsA: null, caromsB: null, innings: null, highRunA: null, highRunB: null };
    const s = standings(3, [wo, g(1, 3, 'A', { innings: 20, highRunA: 8 })], ['POINTS']);
    expect(s.rows[0]).toMatchObject({ playerId: 1, played: 2, won: 2, points: 4, caromsFor: 30, innings: 20, average: 1.5, highRun: 8 });
    expect(s.rows.find((r) => r.playerId === 2)).toMatchObject({ played: 1, lost: 1, caromsAgainst: 0, innings: 0 });
  });

  it('empate sin resolver: se marca, el orden por siembra es solo referencia, y el orden manual lo resuelve', () => {
    const s = standings(3, cycle(), ['POINTS', 'HEAD_TO_HEAD']);
    expect(s.ties).toEqual([{ playerIds: [1, 2, 3], from: 1, to: 3, manual: false }]);
    expect(s.rows.every((r) => r.tieUnresolved)).toBe(true);

    const resolved = standings(3, cycle(), ['POINTS', 'HEAD_TO_HEAD'], { manual: [[3, 1, 2]] });
    expect(order(resolved)).toEqual([3, 1, 2]);
    expect(resolved.rows.every((r) => !r.tieUnresolved && r.tieResolvedManually)).toBe(true);
  });

  it('un orden manual de otro conjunto de jugadores no se aplica', () => {
    const s = standings(3, cycle(), ['POINTS'], { manual: [[1, 2]] });
    expect(s.rows.every((r) => r.tieUnresolved)).toBe(true);
  });

  it('el jugador retirado durante la fase va al final y no clasifica', () => {
    const retiro: StandingMatch = { ...g(2, 3, 'B'), outcome: 'RETIRO', caromsA: null, caromsB: null, innings: null, highRunA: null, highRunB: null };
    const s = standings(3, [g(1, 2, 'B'), g(1, 3, 'A'), retiro], ['POINTS'], { withdrawn: [2] });
    expect(order(s)).toEqual([1, 3, 2]);
    expect(s.rows[2]).toMatchObject({ playerId: 2, eligible: false, withdrawn: true, points: 2 });
  });
});

// ═══════════════════════════ Avance del torneo ═══════════════════════════

const entrants = (n: number): EnrolledEntrant[] =>
  Array.from({ length: n }, (_, i) => ({ tournamentPlayerId: 100 + i, playerId: i + 1, name: `J${i + 1}`, seed: i + 1 }));

/** Convierte un FixturePlan en el estado que leería la base (ids ficticios). */
function planToState(plan: FixturePlan): StateInput & { byKey: Map<string, StateMatch> } {
  const phaseId = (i: number) => i + 1;
  const groupIds = new Map<string, number>();
  const matchIds = new Map<string, number>();
  let gid = 0;
  let mid = 0;
  for (const p of plan.phases) {
    for (const gr of p.groups) groupIds.set(`${p.index}:${gr.key}`, ++gid);
    for (const m of p.matches) matchIds.set(m.key, ++mid);
  }
  const byKey = new Map<string, StateMatch>();
  const matches: StateMatch[] = plan.phases.flatMap((p) =>
    p.matches.map((m) => {
      const slot = (side: 'A' | 'B', s: (typeof m)['a']) => {
        const src = s.source;
        return {
          side,
          sourceType: src.type,
          sourcePhaseId: src.type === 'STANDING' || src.type === 'QUALIFIER' ? phaseId(src.phaseIndex) : null,
          sourceGroupId: src.type === 'GROUP_POSITION' ? groupIds.get(`${src.phaseIndex}:${src.groupKey}`)! : null,
          sourceMatchId: src.type === 'MATCH_WINNER' || src.type === 'MATCH_LOSER' ? matchIds.get(src.matchKey)! : null,
          position: src.type === 'GROUP_POSITION' || src.type === 'STANDING' ? src.position : null,
          rank: src.type === 'QUALIFIER' ? src.rank : null,
        };
      };
      const sm: StateMatch = {
        id: matchIds.get(m.key)!,
        phaseId: phaseId(p.index),
        groupId: m.groupKey ? groupIds.get(`${p.index}:${m.groupKey}`)! : null,
        order: m.order,
        round: m.round,
        status: 'PENDIENTE',
        outcome: null,
        isAutomatic: false,
        playerAId: m.a.source.type === 'PLAYER' ? m.a.source.entrant.playerId : null,
        playerBId: m.b.source.type === 'PLAYER' ? m.b.source.entrant.playerId : null,
        winnerId: null,
        caromsA: null, caromsB: null, innings: null, highRunA: null, highRunB: null,
        slots: [slot('A', m.a), slot('B', m.b)],
      };
      byKey.set(m.key, sm);
      return sm;
    }),
  );
  const names = new Map(plan.phases.flatMap((p) => p.groups.flatMap((gr) => gr.members.map((e) => [e.playerId, e] as const))));
  return {
    byKey,
    phases: plan.phases.map((p) => ({
      id: phaseId(p.index),
      order: p.order,
      type: p.type,
      settings: p.settings,
      groups: p.groups.map((gr) => ({ id: groupIds.get(`${p.index}:${gr.key}`)!, name: gr.name, playerIds: gr.members.map((e) => e.playerId) })),
    })),
    matches,
    enrollments: [...names.values()].map((e) => ({ playerId: e.playerId, name: e.name, seed: e.seed, withdrawn: false })),
    manualOrders: [],
  };
}

/** Recalcula y aplica (como hace tournament-sync en la base). Devuelve los conflictos. */
function sync(state: StateInput) {
  const computed = computeTournamentState(state);
  const plan = planSync(state, computed);
  if (!plan.conflicts.length) applySyncPlan(state, plan);
  return { computed, conflicts: plan.conflicts };
}

/** Reloj ficticio: cada evento (partida jugada, retiro) ocurre después del anterior. */
let clock = 0;
const tick = () => new Date(Date.UTC(2026, 10, 20) + ++clock * 60_000);

/** Carga un resultado "a mano": gana `winnerId` 30 a `loserCaroms`. */
function play(m: StateMatch, winnerId: number, o: { loserCaroms?: number; innings?: number } = {}) {
  const aWins = m.playerAId === winnerId;
  const at = tick();
  Object.assign(m, {
    status: 'FINALIZADA', outcome: 'NORMAL', isAutomatic: false, winnerId, startedAt: at, playedAt: at,
    caromsA: aWins ? 30 : (o.loserCaroms ?? 20), caromsB: aWins ? (o.loserCaroms ?? 20) : 30,
    innings: o.innings ?? 30, highRunA: 5, highRunB: 5,
  });
}

/** Juega todas las partidas pendientes con jugadores de una fase: gana el de menor id (o la regla dada). */
function playPhase(state: StateInput, phaseId: number, pick: (m: StateMatch) => number = (m) => Math.min(m.playerAId!, m.playerBId!), filter: (m: StateMatch) => boolean = () => true) {
  for (const m of state.matches) {
    if (m.phaseId === phaseId && m.status !== 'FINALIZADA' && m.playerAId && m.playerBId && filter(m)) play(m, pick(m));
  }
  return sync(state);
}

const template = (id: string) => structuredClone(TOURNAMENT_TEMPLATES.find((t) => t.id === id)!.config);
const koMatches = (s: StateInput) => s.matches.filter((m) => m.phaseId === 2).sort((a, b) => a.order! - b.order!);
const pair = (m: StateMatch) => [m.playerAId, m.playerBId];

describe('avance: grupos → cuartos (cruce 1A-2B)', () => {
  const setup = () => planToState(buildFixture(template('grupos-eliminacion'), entrants(16), seededRng(7)));

  it('los cuartos se completan solos con los 1º y 2º de cada grupo', () => {
    const s = setup();
    const { computed } = playPhase(s, 1);
    const groupA = s.phases[0].groups[0];
    const [firstA, secondA] = [...groupA.playerIds].sort((a, b) => a - b);
    expect(computed.groups.get(groupA.id)!.rows.map((r) => r.playerId).slice(0, 2)).toEqual([firstA, secondA]);
    const qf = koMatches(s).filter((m) => m.slots.every((x) => x.sourceType === 'GROUP_POSITION'));
    expect(qf).toHaveLength(4);
    expect(qf.every((m) => m.playerAId && m.playerBId)).toBe(true);
    const qfWithFirstA = qf.find((m) => m.slots.some((x) => x.sourceGroupId === groupA.id && x.position === 1))!;
    expect(qfWithFirstA.playerAId).toBe(firstA);
  });

  it('un grupo sin terminar deja sus lugares "por definir" (los demás se completan)', () => {
    const s = setup();
    const groupA = s.phases[0].groups[0].id;
    let skipped = false;
    playPhase(s, 1, undefined, (m) => {
      if (m.groupId === groupA && !skipped) return !(skipped = true);
      return true;
    });
    const qf = koMatches(s).filter((m) => m.slots[0].sourceType === 'GROUP_POSITION');
    for (const m of qf) {
      for (const slot of m.slots) {
        const id = slot.side === 'A' ? m.playerAId : m.playerBId;
        if (slot.sourceGroupId === groupA) expect(id).toBeNull();
        else expect(id).not.toBeNull();
      }
    }
  });

  it('el ganador de cada partida avanza a la siguiente ronda, hasta la final', () => {
    const s = setup();
    playPhase(s, 1);
    playPhase(s, 2); // cuartos
    playPhase(s, 2); // semis
    const final = koMatches(s).at(-1)!;
    expect(final.playerAId && final.playerBId).toBeTruthy();
    playPhase(s, 2);
    expect(final.status).toBe('FINALIZADA');
    expect(final.winnerId).toBe(1); // gana siempre el de menor id: el 1 es campeón
  });

  it('corregir un resultado de grupo que cambia el 1º es posible si los cuartos no se jugaron, y se rechaza si ya se jugaron', () => {
    const s = setup();
    playPhase(s, 1);
    const groupA = s.phases[0].groups[0];
    const [first, second] = [...groupA.playerIds].sort((a, b) => a - b);
    const direct = s.matches.find((m) => m.groupId === groupA.id && pair(m).includes(first) && pair(m).includes(second))!;
    const qfOf = (id: number) => koMatches(s).find((m) => pair(m).includes(id))!;

    // Corrección antes de jugar cuartos: el 2º le ganó al 1º → ahora el 2º es 1º del grupo
    play(direct, second);
    expect(sync(s).conflicts).toEqual([]);
    const qf = qfOf(second);
    const slotOfSecond = qf.slots.find((x) => (x.side === 'A' ? qf.playerAId : qf.playerBId) === second)!;
    expect(slotOfSecond).toMatchObject({ sourceGroupId: groupA.id, position: 1 });

    // Se juegan los cuartos y se intenta volver a corregir → conflicto con los cuartos afectados
    playPhase(s, 2, undefined, (m) => m.round === 1);
    play(direct, first);
    const { conflicts } = sync(s);
    expect(conflicts.length).toBeGreaterThan(0);
  });

  it('una corrección que no cambia las posiciones se permite aunque los cuartos ya se hayan jugado', () => {
    const s = setup();
    playPhase(s, 1);
    playPhase(s, 2, undefined, (m) => m.round === 1);
    const anyGroupMatch = s.matches.find((m) => m.phaseId === 1)!;
    play(anyGroupMatch, anyGroupMatch.winnerId!, { loserCaroms: 5, innings: 45 }); // mismo ganador, otros números
    expect(sync(s).conflicts).toEqual([]);
  });

  it('anular "hacia atrás" (de la última ronda a la primera) permite corregir', () => {
    const s = setup();
    playPhase(s, 1);
    playPhase(s, 2, undefined, (m) => m.round === 1);
    const qf = koMatches(s).filter((m) => m.round === 1);
    // Anular un cuarto: la semifinal que dependía vuelve a "por definir"
    const target = qf[0];
    const winner = target.winnerId!;
    Object.assign(target, { status: 'PENDIENTE', outcome: null, winnerId: null, caromsA: null, caromsB: null, innings: null });
    expect(sync(s).conflicts).toEqual([]);
    expect(koMatches(s).some((m) => m.round === 2 && pair(m).includes(winner))).toBe(false);
  });
});

describe('mejores terceros y ranking de clasificados (RANKED)', () => {
  const config = (): TournamentConfig => ({
    version: 1,
    rules: { ...template('grupos-eliminacion').rules },
    phases: [
      {
        type: 'GRUPOS', name: 'Grupos', groups: { mode: 'GROUP_COUNT', value: 3 }, legs: 1,
        qualifiersPerGroup: 2, bestRanked: { position: 3, count: 2 },
      },
      { type: 'ELIMINACION', name: 'Final', entrants: 8, pairing: 'RANKED', thirdPlaceMatch: false },
    ],
  });
  const setup = () => planToState(buildFixture(config(), entrants(12), seededRng(3)));
  const sortedIds = (s: StateInput, gi: number) => [...s.phases[0].groups[gi].playerIds].sort((a, b) => a - b);
  const qualifierIds = (s: StateInput) =>
    koMatches(s).flatMap((m) => m.slots.filter((x) => x.sourceType === 'QUALIFIER').map((x) => ({ rank: x.rank!, id: x.side === 'A' ? m.playerAId : m.playerBId })));

  it('clasifican los 2 mejores terceros (por promedio) y el ranking ordena 1º, 2º y terceros', () => {
    const s = setup();
    // Los terceros pierden por distinto margen: el del grupo C hace menos carambolas → peor promedio
    const thirdOf = (gi: number) => sortedIds(s, gi)[2];
    const loserCaroms = (m: StateMatch) => {
      const gi = s.phases[0].groups.findIndex((gr) => gr.id === m.groupId);
      return pair(m).includes(thirdOf(gi)) ? [20, 15, 5][gi] : 20;
    };
    for (const m of s.matches.filter((x) => x.phaseId === 1)) {
      play(m, Math.min(m.playerAId!, m.playerBId!), { loserCaroms: loserCaroms(m) });
    }
    const { computed } = sync(s);
    const q = computed.qualification.get(1)!;
    expect(q.complete).toBe(true);
    expect(q.ranking).toHaveLength(8);
    expect(q.ranking.slice(0, 3).every((e) => e.level === 1)).toBe(true);
    expect(q.ranking.slice(6).map((e) => e.playerId)).toEqual([thirdOf(0), thirdOf(1)]);
    expect(q.qualified.get(thirdOf(2))).toBeUndefined();
    const placed = qualifierIds(s);
    expect(placed.every((p) => p.id !== null)).toBe(true);
    expect(placed.find((p) => p.rank === 8)!.id).toBe(thirdOf(1));
  });

  it('si los terceros empatan en todo, sus lugares quedan "por definir" hasta que un ADMIN fija el orden', () => {
    const s = setup();
    playPhase(s, 1);
    const { computed } = sync(s);
    const tie = computed.unresolvedTies.find((t) => t.groupId === null);
    expect(tie).toBeDefined();
    expect(qualifierIds(s).some((p) => p.id === null)).toBe(true);

    // Con RANKED importa el orden entre grupos en cada nivel (1º, 2º, terceros): se resuelven todos
    let pending = computed.unresolvedTies.filter((t) => t.groupId === null);
    for (let guard = 0; pending.length && guard < 5; guard++) {
      for (const t of pending) s.manualOrders.push({ phaseId: 1, groupId: null, playerIds: t.playerIds });
      pending = sync(s).computed.unresolvedTies.filter((t) => t.groupId === null);
    }
    expect(pending).toEqual([]);
    expect(qualifierIds(s).every((p) => p.id !== null)).toBe(true);
  });
});

describe('empate sin resolver dentro de un grupo', () => {
  it('bloquea los lugares que dependen de esas posiciones hasta el orden manual', () => {
    const s = planToState(buildFixture(template('grupos-eliminacion'), entrants(16), seededRng(7)));
    const groupA = s.phases[0].groups[0];
    const [p1, p2, p3, p4] = [...groupA.playerIds].sort((a, b) => a - b);
    // Triángulo perfecto entre p1, p2 y p3 (mismos números): nada los separa
    const beats: Record<string, number> = { [`${p1}-${p2}`]: p1, [`${p2}-${p3}`]: p2, [`${p1}-${p3}`]: p3 };
    playPhase(s, 1, (m) => {
      const [a, b] = [m.playerAId!, m.playerBId!].sort((x, y) => x - y);
      if (a === p4 || b === p4) return a === p4 ? b : a; // p4 pierde todo
      return beats[`${a}-${b}`] ?? Math.min(a, b);
    });
    const { computed } = sync(s);
    const tie = computed.unresolvedTies.find((t) => t.groupId === groupA.id)!;
    expect(tie).toMatchObject({ from: 1, to: 3, affectsQualification: true });
    const fromA = (st: StateInput) => koMatches(st).flatMap((m) => m.slots.filter((x) => x.sourceGroupId === groupA.id).map((x) => (x.side === 'A' ? m.playerAId : m.playerBId)));
    expect(fromA(s)).toEqual([null, null]);

    s.manualOrders.push({ phaseId: 1, groupId: groupA.id, playerIds: [p2, p3, p1] });
    sync(s);
    expect(fromA(s).sort((x, y) => x! - y!)).toEqual([p2, p3].sort((x, y) => x - y));
  });
});

describe('retiros', () => {
  const setup = () => planToState(buildFixture(template('grupos-eliminacion'), entrants(16), seededRng(7)));
  const withdraw = (s: StateInput, id: number) => {
    Object.assign(s.enrollments.find((e) => e.playerId === id)!, { withdrawn: true, withdrawnAt: tick() });
    return sync(s);
  };
  const autoKo = (s: StateInput) => koMatches(s).filter((m) => m.isAutomatic);

  it('en grupos: sus partidas pendientes las gana el rival, las ya jugadas se mantienen y no clasifica', () => {
    const s = setup();
    const groupA = s.phases[0].groups[0];
    const best = Math.min(...groupA.playerIds);
    const groupMatches = s.matches.filter((m) => m.groupId === groupA.id && pair(m).includes(best));
    play(groupMatches[0], best); // una jugada (la gana él)
    withdraw(s, best);
    expect(groupMatches[0]).toMatchObject({ outcome: 'NORMAL', winnerId: best, isAutomatic: false });
    for (const m of groupMatches.slice(1)) {
      expect(m).toMatchObject({ status: 'FINALIZADA', outcome: 'RETIRO', isAutomatic: true });
      expect(m.winnerId).not.toBe(best);
    }
    const { computed } = playPhase(s, 1);
    const rows = computed.groups.get(groupA.id)!.rows;
    expect(rows.at(-1)).toMatchObject({ playerId: best, eligible: false });
    expect(koMatches(s).some((m) => pair(m).includes(best))).toBe(false);
  });

  it('clasificado que se retira ANTES de la primera partida de la eliminación: el siguiente de su grupo ocupa su lugar', () => {
    const s = setup();
    playPhase(s, 1);
    const groupA = s.phases[0].groups[0];
    const [first, second, third] = [...groupA.playerIds].sort((a, b) => a - b);
    const placeOf = (st: StateInput, position: number) => {
      const m = koMatches(st).find((x) => x.slots.some((sl) => sl.sourceGroupId === groupA.id && sl.position === position))!;
      const slot = m.slots.find((sl) => sl.sourceGroupId === groupA.id && sl.position === position)!;
      return slot.side === 'A' ? m.playerAId : m.playerBId;
    };
    expect([placeOf(s, 1), placeOf(s, 2)]).toEqual([first, second]);

    const { computed, conflicts } = withdraw(s, first);
    expect(conflicts).toEqual([]);
    // Corren las posiciones: el 2º pasa a 1º y el 3º entra como 2º; nadie gana por retiro
    expect([placeOf(s, 1), placeOf(s, 2)]).toEqual([second, third]);
    expect(computed.groups.get(groupA.id)!.rows.at(-1)).toMatchObject({ playerId: first, eligible: false, withdrawn: true });
    expect(autoKo(s)).toEqual([]);
    expect(koMatches(s).some((m) => pair(m).includes(first))).toBe(false);
  });

  it('retiro antes de la eliminación con mejores terceros: se recalculan los terceros que clasifican', () => {
    const config: TournamentConfig = {
      version: 1,
      rules: { ...template('grupos-eliminacion').rules },
      phases: [
        { type: 'GRUPOS', name: 'Grupos', groups: { mode: 'GROUP_COUNT', value: 3 }, legs: 1, qualifiersPerGroup: 2, bestRanked: { position: 3, count: 2 } },
        { type: 'ELIMINACION', name: 'Final', entrants: 8, pairing: 'RANKED', thirdPlaceMatch: false },
      ],
    };
    const s = planToState(buildFixture(config, entrants(12), seededRng(3)));
    const ids = (gi: number) => [...s.phases[0].groups[gi].playerIds].sort((a, b) => a - b);
    // Los terceros pierden por distinto margen → por promedio: A mejor, B segundo, C queda afuera
    for (const m of s.matches.filter((x) => x.phaseId === 1)) {
      const gi = s.phases[0].groups.findIndex((gr) => gr.id === m.groupId);
      play(m, Math.min(m.playerAId!, m.playerBId!), { loserCaroms: pair(m).includes(ids(gi)[2]) ? [20, 15, 5][gi] : 20 });
    }
    let q = sync(s).computed.qualification.get(1)!;
    expect(q.qualified.get(ids(0)[2])).toBe('MEJOR_POSICION');
    expect(q.qualified.get(ids(2)[2])).toBeUndefined();

    // Se retira el 2º del grupo A: su 3º pasa a clasificar directo y entra el 3º del grupo C
    q = withdraw(s, ids(0)[1]).computed.qualification.get(1)!;
    expect(q.qualified.get(ids(0)[2])).toBe('DIRECTO');
    expect(q.qualified.get(ids(1)[2])).toBe('MEJOR_POSICION');
    expect(q.qualified.get(ids(2)[2])).toBe('MEJOR_POSICION');
    expect(q.qualified.has(ids(0)[1])).toBe(false);
    expect(q.ranking.every((e) => e.playerId !== null && e.playerId !== ids(0)[1])).toBe(true);
  });

  it('retiro con la eliminación YA empezada: conserva su lugar y su rival avanza por retiro', () => {
    const s = setup();
    playPhase(s, 1);
    const qf = koMatches(s).filter((m) => m.round === 1);
    play(qf[1], Math.min(...(pair(qf[1]) as number[]))); // la eliminación ya empezó
    sync(s);

    const [a, b] = pair(qf[0]) as number[];
    const { conflicts } = withdraw(s, a);
    expect(conflicts).toEqual([]);
    expect(qf[0]).toMatchObject({ status: 'FINALIZADA', outcome: 'RETIRO', winnerId: b, isAutomatic: true });
    expect(pair(qf[0])).toContain(a); // no se corrieron posiciones
    expect(koMatches(s).some((m) => m.round === 2 && pair(m).includes(b))).toBe(true);

    // El ganador de otro cuarto se retira: su semifinal la gana el rival
    const winner = qf[1].winnerId!;
    const semi = koMatches(s).find((m) => m.round === 2 && pair(m).includes(winner))!;
    withdraw(s, winner);
    expect(semi).toMatchObject({ status: 'FINALIZADA', outcome: 'RETIRO', winnerId: b });
  });

  it('una partida EN_JUEGO de la eliminación también cuenta como "ya empezó"', () => {
    const s = setup();
    playPhase(s, 1);
    const qf = koMatches(s).filter((m) => m.round === 1);
    Object.assign(qf[1], { status: 'EN_JUEGO', startedAt: tick() });
    const [a, b] = pair(qf[0]) as number[];
    withdraw(s, a);
    expect(qf[0]).toMatchObject({ outcome: 'RETIRO', winnerId: b });
  });
});

describe('W.O. en eliminación', () => {
  it('el ganador por W.O. avanza igual que con un resultado normal', () => {
    const s = planToState(buildFixture(template('eliminacion-directa'), entrants(4), seededRng(1)));
    const real = s.matches.filter((m) => m.phaseId === 1).sort((a, b) => a.order! - b.order!)[0];
    Object.assign(real, { status: 'FINALIZADA', outcome: 'WO', winnerId: real.playerBId });
    sync(s);
    const final = s.matches.find((m) => m.slots.some((x) => x.sourceMatchId === real.id))!;
    expect(pair(final)).toContain(real.playerBId);
  });
});
