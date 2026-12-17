/**
 * Estado derivado de un torneo a partir de sus partidas y resultados. Puro (sin Nest ni Prisma).
 *
 * Se recalcula COMPLETO después de cada cambio (carga, corrección, anulación, W.O., retiro,
 * desempate manual) y se compara con la base de datos (ver matches/tournament-sync.ts):
 *  - qué jugador ocupa cada lugar "por definir" (MatchSlot);
 *  - resultados AUTOMÁTICOS: partidas de un retirado (las gana el rival) y lugares vacantes;
 *  - tablas de posiciones, clasificados y empates sin resolver.
 * Así una corrección actualiza sola el cuadro, y el servicio solo tiene que rechazar los cambios
 * que tocarían partidas ya jugadas.
 */
import type { PhaseSettings } from './build-fixture.js';
import type { PhaseType, Points, Tiebreaker } from './config.types.js';
import type { Side } from './match-result.js';
import {
  type GroupStandings,
  type ManualOrderLookup,
  type Outcome,
  type PhaseQualification,
  type PositionResolution,
  type StandingMatch,
  type StandingMember,
  type TieCluster,
  computeGroupStandings,
  computePhaseQualification,
  manualOrderLookup,
  positionAt,
} from './standings.js';

export type SlotSourceType = 'PLAYER' | 'GROUP_POSITION' | 'STANDING' | 'QUALIFIER' | 'MATCH_WINNER' | 'MATCH_LOSER';
export type MatchStatus = 'PENDIENTE' | 'EN_JUEGO' | 'FINALIZADA';

export interface StateSlot {
  side: Side;
  sourceType: SlotSourceType;
  sourcePhaseId: number | null;
  sourceGroupId: number | null;
  sourceMatchId: number | null;
  position: number | null;
  rank: number | null;
}

export interface StateMatch {
  id: number;
  phaseId: number;
  groupId: number | null;
  order: number | null;
  /** Jornada o ronda del cuadro (informativo). */
  round?: number | null;
  /** "Semifinal", "Jornada 2"… (informativo). */
  roundName?: string | null;
  status: MatchStatus;
  /** Cuándo empezó / terminó (para saber si una fase ya arrancó cuando alguien se retiró). */
  startedAt?: Date | null;
  playedAt?: Date | null;
  outcome: Outcome | null;
  isAutomatic: boolean;
  playerAId: number | null;
  playerBId: number | null;
  winnerId: number | null;
  caromsA: number | null;
  caromsB: number | null;
  inningsA: number | null;
  inningsB: number | null;
  highRunA: number | null;
  highRunB: number | null;
  /** Entrada de la mayor serie de cada jugador (para ENT. SERIE en las tablas). */
  highRunInningA?: number | null;
  highRunInningB?: number | null;
  /** Sets ganados (null en partida única o W.O.). */
  setsA?: number | null;
  setsB?: number | null;
  slots: StateSlot[];
}

export interface StatePhase {
  id: number;
  /** Nombre visible (informativo). */
  name?: string;
  order: number;
  type: PhaseType;
  settings: PhaseSettings;
  groups: { id: number; name: string; playerIds: number[] }[];
}

export interface StateEnrollment {
  playerId: number;
  name: string;
  seed: number | null;
  withdrawn: boolean;
  /** Cuándo se retiró (null = no se retiró). Sin fecha se toma como "antes de todo". */
  withdrawnAt?: Date | null;
  /**
   * Check-in AUSENTE (no se presentó): como un retiro desde el principio, pero sus partidas pendientes
   * las ganan los rivales por W.O. automático ("No se presentó"). Si vuelve a quedar presente, esos
   * W.O. se deshacen solos (el sync recalcula todo).
   */
  absent?: boolean;
}

export interface StateInput {
  phases: StatePhase[];
  matches: StateMatch[];
  enrollments: StateEnrollment[];
  /** Órdenes fijados a mano para empates sin resolver (los más nuevos al final). */
  manualOrders: { phaseId: number; groupId: number | null; playerIds: number[] }[];
}

export interface AutoResult {
  outcome: 'WO' | 'RETIRO';
  /** null = ninguno de los dos puede seguir (ambos retirados / vacantes). */
  winnerSide: Side | null;
  note: string;
}

export interface DesiredMatch {
  playerAId: number | null;
  playerBId: number | null;
  /** Resultado que pone el sistema (null = ninguno). */
  auto: AutoResult | null;
}

export interface UnresolvedTie {
  phaseId: number;
  /** null = empate entre jugadores de distintos grupos (ranking de clasificados). */
  groupId: number | null;
  playerIds: number[];
  from: number;
  to: number;
  /** Afecta quién clasifica o contra quién se juega en la fase siguiente. */
  affectsQualification: boolean;
}

export interface TournamentState {
  matches: Map<number, DesiredMatch>;
  groups: Map<number, GroupStandings>;
  qualification: Map<number, PhaseQualification>;
  /** Empates sin resolver en grupos/fases terminados: el panel los avisa. */
  unresolvedTies: UnresolvedTie[];
}

type SideState = { kind: 'PLAYER'; playerId: number } | { kind: 'PENDING' } | { kind: 'VACANT' };

interface Effective {
  finished: boolean;
  playerAId: number | null;
  playerBId: number | null;
  winnerId: number | null;
  /** El lado sin jugador posible (vacante) también cuenta como "no gana". */
  vacantA: boolean;
  vacantB: boolean;
}

/** Partida jugada / cargada por una persona (no se toca automáticamente). */
export const isManuallyFinished = (m: Pick<StateMatch, 'status' | 'isAutomatic'>) =>
  m.status === 'FINALIZADA' && !m.isAutomatic;

export function computeTournamentState(input: StateInput): TournamentState {
  const enrollment = new Map(input.enrollments.map((e) => [e.playerId, e]));
  const withdrawn = (id: number | null) => id !== null && !!enrollment.get(id)?.withdrawn;
  const absent = (id: number | null) => id !== null && !!enrollment.get(id)?.absent && !enrollment.get(id)?.withdrawn;
  /** No puede jugar: se retiró o no se presentó. */
  const out = (id: number | null) => withdrawn(id) || absent(id);
  const nameOf = (id: number | null) => (id !== null ? (enrollment.get(id)?.name ?? `Jugador ${id}`) : '');

  const desired = new Map<number, DesiredMatch>();
  const effective = new Map<number, Effective>();
  const groups = new Map<number, GroupStandings>();
  const qualification = new Map<number, PhaseQualification>();
  const unresolvedTies: UnresolvedTie[] = [];

  const manualFor = (phaseId: number, groupId: number | null): ManualOrderLookup =>
    manualOrderLookup(input.manualOrders.filter((o) => o.phaseId === phaseId && o.groupId === groupId).map((o) => o.playerIds));

  // ¿Qué fases son referenciadas como "Clasificado nº k"?
  const rankingNeededFor = new Set(
    input.matches.flatMap((m) => m.slots.filter((s) => s.sourceType === 'QUALIFIER').map((s) => s.sourcePhaseId)),
  );

  const phases = [...input.phases].sort((a, b) => a.order - b.order);

  /** Cuándo empezó una fase: la primera partida jugada a mano o en juego (null = no empezó). */
  const phaseStart = (phaseId: number): number | null => {
    const times = input.matches
      .filter((m) => m.phaseId === phaseId && (isManuallyFinished(m) || m.status === 'EN_JUEGO'))
      .map((m) => (m.startedAt ?? m.playedAt ?? new Date(0)).getTime());
    return times.length ? Math.min(...times) : null;
  };
  /** ¿Se retiró antes de que empezara la fase siguiente a `phase`? (sin fase siguiente: no) */
  const withdrewBeforeNext = (phase: StatePhase, playerId: number): boolean => {
    const e = enrollment.get(playerId);
    if (!e?.withdrawn) return false;
    const next = phases.find((p) => p.order === phase.order + 1);
    if (!next) return false;
    const start = phaseStart(next.id);
    return start === null || (e.withdrawnAt?.getTime() ?? 0) < start;
  };

  for (const phase of phases) {
    const matches = input.matches
      .filter((m) => m.phaseId === phase.id)
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.id - b.id);

    if (phase.type === 'ELIMINACION') {
      for (const m of matches) resolveKnockoutMatch(m);
      continue;
    }

    // ── Grupos / liga: los jugadores son fijos; solo hay resultados automáticos por retiro ──
    for (const m of matches) {
      let auto: AutoResult | null = null;
      if (!isManuallyFinished(m) && m.playerAId !== null && m.playerBId !== null) {
        auto = retirementResult(m.playerAId, m.playerBId);
      }
      desired.set(m.id, { playerAId: m.playerAId, playerBId: m.playerBId, auto });
      effective.set(m.id, effectiveOf(m, auto, m.playerAId, m.playerBId));
    }

    const rules = phase.settings.rules;
    const groupInputs = phase.groups.map((g) => {
      const groupMatches = matches.filter((m) => m.groupId === g.id);
      const members: StandingMember[] = g.playerIds.map((id) => ({
        playerId: id,
        name: nameOf(id),
        seed: enrollment.get(id)?.seed ?? null,
        withdrawn: withdrawn(id),
        absent: absent(id),
        withdrewBeforeNextPhase: withdrewBeforeNext(phase, id),
      }));
      const standings = computeGroupStandings({
        members,
        finished: finishedForStandings(groupMatches),
        totalMatches: groupMatches.length,
        points: rules.points,
        tiebreakers: rules.tiebreakers,
        manual: manualFor(phase.id, g.id),
      });
      groups.set(g.id, standings);
      return { groupId: g.id, members, standings };
    });

    const relevantMax = relevantPositions(phase);
    for (const g of groupInputs) {
      if (!g.standings.complete) continue;
      for (const t of g.standings.ties.filter((x) => !x.manual)) {
        unresolvedTies.push({
          phaseId: phase.id,
          groupId: g.groupId,
          playerIds: t.playerIds,
          from: t.from,
          to: t.to,
          affectsQualification: t.from <= relevantMax,
        });
      }
    }

    if (phase.type === 'GRUPOS') {
      const q = computePhaseQualification({
        groups: groupInputs,
        qualifiersPerGroup: phase.settings.qualification?.qualifiersPerGroup ?? 0,
        bestRanked: phase.settings.qualification?.bestRanked ?? null,
        tiebreakers: rules.tiebreakers,
        manual: manualFor(phase.id, null),
        rankingNeeded: rankingNeededFor.has(phase.id),
      });
      qualification.set(phase.id, q);
      for (const t of q.ties.filter((x) => !x.manual)) {
        unresolvedTies.push({ phaseId: phase.id, groupId: null, playerIds: t.playerIds, from: t.from, to: t.to, affectsQualification: true });
      }
    }
  }

  return { matches: desired, groups, qualification, unresolvedTies };

  // ─────────── Ayudantes (cierran sobre el estado) ───────────

  function retirementResult(a: number, b: number): AutoResult | null {
    const oa = out(a);
    const ob = out(b);
    if (!oa && !ob) return null;
    // Un retiro manda sobre una ausencia (el retirado sí estuvo en el torneo)
    const outcome = withdrawn(a) || withdrawn(b) ? 'RETIRO' : 'WO';
    const reasons = [oa ? reasonOf(a) : null, ob ? reasonOf(b) : null].filter(Boolean).join(' y ');
    return { outcome, winnerSide: oa && ob ? null : oa ? 'B' : 'A', note: capitalize(reasons) };
  }

  function reasonOf(id: number | null): string {
    return absent(id) ? `${nameOf(id)} no se presentó` : `retiro de ${nameOf(id)}`;
  }

  function resolveKnockoutMatch(m: StateMatch) {
    const sideA = resolveSlot(m, 'A');
    const sideB = resolveSlot(m, 'B');
    const idA = sideA.kind === 'PLAYER' ? sideA.playerId : null;
    const idB = sideB.kind === 'PLAYER' ? sideB.playerId : null;

    let auto: AutoResult | null = null;
    if (!isManuallyFinished(m) && sideA.kind !== 'PENDING' && sideB.kind !== 'PENDING') {
      const badA = sideA.kind === 'VACANT' || out(idA);
      const badB = sideB.kind === 'VACANT' || out(idB);
      if (badA || badB) {
        const reason = (s: SideState, id: number | null) => (s.kind === 'VACANT' ? 'lugar vacante' : reasonOf(id));
        const anyWithdrawn = (badA && withdrawn(idA)) || (badB && withdrawn(idB));
        const reasons = [badA ? reason(sideA, idA) : null, badB ? reason(sideB, idB) : null].filter(Boolean).join(' y ');
        auto = {
          outcome: anyWithdrawn ? 'RETIRO' : 'WO',
          winnerSide: badA && badB ? null : badA ? 'B' : 'A',
          note: capitalize(reasons),
        };
      }
    }
    desired.set(m.id, { playerAId: idA, playerBId: idB, auto });

    if (isManuallyFinished(m)) {
      // Se usa lo que se jugó (si cambiaría, el servicio lo detecta como conflicto)
      effective.set(m.id, effectiveOf(m, null, m.playerAId, m.playerBId));
    } else {
      const e = effectiveOf(m, auto, idA, idB);
      e.vacantA = sideA.kind === 'VACANT';
      e.vacantB = sideB.kind === 'VACANT';
      effective.set(m.id, e);
    }
  }

  function resolveSlot(m: StateMatch, side: Side): SideState {
    const slot = m.slots.find((s) => s.side === side);
    const stored = side === 'A' ? m.playerAId : m.playerBId;
    if (!slot || slot.sourceType === 'PLAYER') {
      return stored !== null ? { kind: 'PLAYER', playerId: stored } : { kind: 'VACANT' };
    }
    switch (slot.sourceType) {
      case 'MATCH_WINNER':
      case 'MATCH_LOSER': {
        const src = slot.sourceMatchId !== null ? effective.get(slot.sourceMatchId) : undefined;
        if (!src || !src.finished) return { kind: 'PENDING' };
        if (src.winnerId === null) return { kind: 'VACANT' }; // nadie pudo seguir
        if (slot.sourceType === 'MATCH_WINNER') return { kind: 'PLAYER', playerId: src.winnerId };
        const loserIsA = src.winnerId === src.playerBId;
        const loser = loserIsA ? src.playerAId : src.playerBId;
        const loserVacant = loserIsA ? src.vacantA : src.vacantB;
        return loser === null || loserVacant ? { kind: 'VACANT' } : { kind: 'PLAYER', playerId: loser };
      }
      case 'GROUP_POSITION': {
        const standings = slot.sourceGroupId !== null ? groups.get(slot.sourceGroupId) : undefined;
        return standings ? positionAt(standings, slot.position ?? 0) : { kind: 'PENDING' };
      }
      case 'STANDING': {
        const phase = input.phases.find((p) => p.id === slot.sourcePhaseId);
        const standings = phase?.groups[0] ? groups.get(phase.groups[0].id) : undefined;
        return standings ? positionAt(standings, slot.position ?? 0) : { kind: 'PENDING' };
      }
      case 'QUALIFIER': {
        const q = slot.sourcePhaseId !== null ? qualification.get(slot.sourcePhaseId) : undefined;
        if (!q || !q.complete) return { kind: 'PENDING' };
        const entry = q.ranking[(slot.rank ?? 0) - 1];
        if (!entry) return { kind: 'VACANT' };
        return entry.playerId === null ? { kind: 'PENDING' } : { kind: 'PLAYER', playerId: entry.playerId };
      }
    }
  }

  function effectiveOf(m: StateMatch, auto: AutoResult | null, a: number | null, b: number | null): Effective {
    if (auto) {
      const winnerId = auto.winnerSide === 'A' ? a : auto.winnerSide === 'B' ? b : null;
      return { finished: true, playerAId: a, playerBId: b, winnerId, vacantA: false, vacantB: false };
    }
    return {
      finished: isManuallyFinished(m),
      playerAId: a,
      playerBId: b,
      winnerId: isManuallyFinished(m) ? m.winnerId : null,
      vacantA: false,
      vacantB: false,
    };
  }

  /** Partidas terminadas de un grupo, con los resultados automáticos ya aplicados. */
  function finishedForStandings(groupMatches: StateMatch[]): StandingMatch[] {
    const list: StandingMatch[] = [];
    for (const m of groupMatches) {
      const e = effective.get(m.id)!;
      const auto = desired.get(m.id)!.auto;
      if (!e.finished || m.playerAId === null || m.playerBId === null) continue;
      list.push(
        auto
          ? {
              playerAId: m.playerAId, playerBId: m.playerBId, outcome: auto.outcome, winnerId: e.winnerId,
              caromsA: null, caromsB: null, inningsA: null, inningsB: null, highRunA: null, highRunB: null,
            }
          : {
              playerAId: m.playerAId, playerBId: m.playerBId, outcome: m.outcome ?? 'NORMAL', winnerId: m.winnerId,
              caromsA: m.caromsA, caromsB: m.caromsB, inningsA: m.inningsA, inningsB: m.inningsB, highRunA: m.highRunA, highRunB: m.highRunB,
              highRunInningA: m.highRunInningA ?? null, highRunInningB: m.highRunInningB ?? null,
              setsA: m.setsA ?? null, setsB: m.setsB ?? null,
              playedAt: m.playedAt ?? null, matchId: m.id,
            },
      );
    }
    return list;
  }
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** Hasta qué posición de un grupo importa el orden (clasificación; en la última fase, el 1º). */
function relevantPositions(phase: StatePhase): number {
  const q = phase.settings.qualification;
  if (!q) return 1;
  if (phase.type === 'GRUPOS') {
    const best = q.bestRanked?.position ?? 0;
    return Math.max(q.qualifiersPerGroup ?? 0, best, 1);
  }
  return Math.max(q.qualifiers ?? 0, 1);
}

export type { GroupStandings, PhaseQualification, PositionResolution, Points, Tiebreaker, TieCluster };

// ─────────────────────────── Diferencias con lo guardado ───────────────────────────

export type MatchChange =
  | { matchId: number; players?: { playerAId: number | null; playerBId: number | null }; result: 'SET_AUTO'; auto: AutoResult; winnerId: number | null }
  | { matchId: number; players?: { playerAId: number | null; playerBId: number | null }; result: 'CLEAR_AUTO' }
  | { matchId: number; players: { playerAId: number | null; playerBId: number | null }; result?: undefined };

export interface SyncPlan {
  changes: MatchChange[];
  /** Partidas EN_JUEGO o FINALIZADAS a mano cuyos jugadores cambiarían: la operación se rechaza. */
  conflicts: number[];
}

/**
 * Compara el estado calculado con lo guardado. Nunca cambia los jugadores de una partida
 * EN_JUEGO o finalizada a mano (eso es un conflicto); sí le aplica un resultado automático a
 * una partida EN_JUEGO (p. ej. un jugador se retiró a mitad de partida).
 */
export function planSync(input: StateInput, state: TournamentState): SyncPlan {
  const changes: MatchChange[] = [];
  const conflicts: number[] = [];
  for (const m of input.matches) {
    const d = state.matches.get(m.id);
    if (!d) continue;
    const playersChange = d.playerAId !== m.playerAId || d.playerBId !== m.playerBId;
    const locked = isManuallyFinished(m) || m.status === 'EN_JUEGO';
    if (locked && playersChange) {
      conflicts.push(m.id);
      continue;
    }
    if (isManuallyFinished(m)) continue;
    const players = playersChange ? { playerAId: d.playerAId, playerBId: d.playerBId } : undefined;

    if (d.auto) {
      const winnerId = d.auto.winnerSide === 'A' ? d.playerAId : d.auto.winnerSide === 'B' ? d.playerBId : null;
      const same = m.isAutomatic && m.status === 'FINALIZADA' && m.outcome === d.auto.outcome && m.winnerId === winnerId;
      if (!same || players) changes.push({ matchId: m.id, players, result: 'SET_AUTO', auto: d.auto, winnerId });
    } else if (m.isAutomatic) {
      changes.push({ matchId: m.id, players, result: 'CLEAR_AUTO' });
    } else if (players) {
      changes.push({ matchId: m.id, players });
    }
  }
  return { changes, conflicts };
}

/** Aplica un SyncPlan sobre la entrada (para tests y simulaciones en memoria). */
export function applySyncPlan(input: StateInput, plan: SyncPlan): void {
  for (const c of plan.changes) {
    const m = input.matches.find((x) => x.id === c.matchId)!;
    if (c.players) Object.assign(m, c.players);
    if (c.result === 'SET_AUTO') {
      Object.assign(m, {
        status: 'FINALIZADA', isAutomatic: true, outcome: c.auto.outcome, winnerId: c.winnerId,
        caromsA: null, caromsB: null, inningsA: null, inningsB: null, highRunA: null, highRunB: null,
      });
    } else if (c.result === 'CLEAR_AUTO') {
      Object.assign(m, { status: 'PENDIENTE', isAutomatic: false, outcome: null, winnerId: null });
    }
  }
}
