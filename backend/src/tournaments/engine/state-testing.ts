/**
 * Ayudantes de tests del motor (sin base de datos): convierten un FixturePlan en el estado que
 * leería la base y simulan cargas de resultados + sync. Solo para *.spec.ts.
 */
import { type EnrolledEntrant, type FixturePlan, type PhasePlan } from './build-fixture.js';
import { TOURNAMENT_TEMPLATES } from './templates.js';
import {
  type StateInput,
  type StateMatch,
  applySyncPlan,
  computeTournamentState,
  planSync,
} from './tournament-state.js';

export const entrants = (n: number): EnrolledEntrant[] =>
  Array.from({ length: n }, (_, i) => ({ tournamentPlayerId: 100 + i, playerId: i + 1, name: `J${i + 1}`, seed: i + 1 }));

/** Convierte un FixturePlan en el estado que leería la base (ids ficticios). */
export function planToState(plan: FixturePlan): StateInput & { byKey: Map<string, StateMatch> } {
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
        roundName: m.roundName,
        status: 'PENDIENTE',
        outcome: null,
        isAutomatic: false,
        playerAId: m.a.source.type === 'PLAYER' ? m.a.source.entrant.playerId : null,
        playerBId: m.b.source.type === 'PLAYER' ? m.b.source.entrant.playerId : null,
        winnerId: null,
        caromsA: null, caromsB: null, inningsA: null, inningsB: null, highRunA: null, highRunB: null,
        slots: [slot('A', m.a), slot('B', m.b)],
      };
      byKey.set(m.key, sm);
      return sm;
    }),
  );
  const names = new Map(plan.phases.flatMap((p) => p.groups.flatMap((gr) => gr.members.map((e) => [e.playerId, e] as const))));
  // Eliminación como primera fase: los inscritos están en los slots PLAYER del cuadro
  for (const p of plan.phases) {
    for (const m of p.matches) {
      for (const side of [m.a, m.b]) if (side.source.type === 'PLAYER') names.set(side.source.entrant.playerId, side.source.entrant);
    }
  }
  return {
    byKey,
    phases: plan.phases.map((p) => ({
      id: phaseId(p.index),
      name: p.name,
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

/**
 * Reemplaza (o agrega) en el estado las partidas de una fase con las de `plan`, como hace
 * replacePhaseMatches() en la base ("Generar cuadro"). Las partidas nuevas reciben ids nuevos.
 */
export function appendPhasePlan(state: StateInput, plan: PhasePlan): void {
  const phaseId = plan.index + 1;
  const fresh = planToState({ phases: [plan] });
  const offset = Math.max(0, ...state.matches.map((m) => m.id));
  state.matches = state.matches.filter((m) => m.phaseId !== phaseId);
  for (const m of fresh.matches) {
    m.id += offset;
    for (const sl of m.slots) if (sl.sourceMatchId !== null) sl.sourceMatchId += offset;
    state.matches.push(m);
  }
  state.phases = [...state.phases.filter((p) => p.id !== phaseId), fresh.phases[0]];
}

/** Recalcula y aplica (como hace tournament-sync en la base). Devuelve los conflictos. */
export function sync(state: StateInput) {
  const computed = computeTournamentState(state);
  const plan = planSync(state, computed);
  if (!plan.conflicts.length) applySyncPlan(state, plan);
  return { computed, conflicts: plan.conflicts };
}

/** Reloj ficticio: cada evento (partida jugada, retiro) ocurre después del anterior. */
let clock = 0;
export const tick = () => new Date(Date.UTC(2026, 10, 20) + ++clock * 60_000);

/** Carga un resultado "a mano": gana `winnerId` 30 a `loserCaroms` (las mismas entradas para los dos). */
export function play(m: StateMatch, winnerId: number, o: { loserCaroms?: number; innings?: number } = {}) {
  const aWins = m.playerAId === winnerId;
  const at = tick();
  Object.assign(m, {
    status: 'FINALIZADA', outcome: 'NORMAL', isAutomatic: false, winnerId, startedAt: at, playedAt: at,
    caromsA: aWins ? 30 : (o.loserCaroms ?? 20), caromsB: aWins ? (o.loserCaroms ?? 20) : 30,
    inningsA: o.innings ?? 30, inningsB: o.innings ?? 30, highRunA: 5, highRunB: 5,
  });
}

/** Juega todas las partidas pendientes con jugadores de una fase: gana el de menor id (o la regla dada). */
export function playPhase(state: StateInput, phaseId: number, pick: (m: StateMatch) => number = (m) => Math.min(m.playerAId!, m.playerBId!), filter: (m: StateMatch) => boolean = () => true) {
  for (const m of state.matches) {
    if (m.phaseId === phaseId && m.status !== 'FINALIZADA' && m.playerAId && m.playerBId && filter(m)) play(m, pick(m));
  }
  return sync(state);
}

export const template = (id: string) => structuredClone(TOURNAMENT_TEMPLATES.find((t) => t.id === id)!.config);
export const koMatches = (s: StateInput) => s.matches.filter((m) => m.phaseId === 2).sort((a, b) => a.order! - b.order!);
export const pair = (m: StateMatch) => [m.playerAId, m.playerBId];
