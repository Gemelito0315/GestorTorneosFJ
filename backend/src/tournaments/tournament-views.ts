/**
 * Arma las respuestas de la API de torneos (público y panel) a partir de Prisma.
 * Lo público NUNCA incluye datos de cuentas: los jugadores usan PUBLIC_PLAYER_SELECT.
 */
import type { Prisma } from '../generated/prisma/client.js';
import { PUBLIC_PLAYER_SELECT } from '../players/players.service.js';
import type { StorageService } from '../storage/storage.service.js';
import type { PhaseSettings } from './engine/build-fixture.js';
import type { TournamentConfig } from './engine/config.types.js';
import { validateTournamentConfig } from './engine/config-validator.js';
import { advantages, targetFor } from './engine/match-result.js';
import { computeOverallStandings, type StandingRow } from './engine/standings.js';
import { type TournamentState, computeTournamentState } from './engine/tournament-state.js';
import { toStateInput } from './tournament-sync.js';
import {
  TRANSITIONS,
  type TournamentAction,
  type TournamentStatus,
  checkAction,
  checkTransition,
} from './engine/tournament-policy.js';

export const TOURNAMENT_DETAIL_INCLUDE = {
  _count: { select: { players: true } },
  players: {
    select: {
      id: true,
      playerId: true,
      seed: true,
      targetPoints: true,
      withdrawnAt: true,
      withdrawReason: true,
      player: { select: { name: true } },
    },
  },
  phases: {
    orderBy: { order: 'asc' },
    include: {
      groups: {
        orderBy: { name: 'asc' },
        include: {
          players: {
            include: {
              tournamentPlayer: {
                select: { id: true, seed: true, targetPoints: true, player: { select: PUBLIC_PLAYER_SELECT } },
              },
            },
          },
        },
      },
      matches: {
        orderBy: [{ order: 'asc' }],
        include: {
          slots: true,
          playerA: { select: PUBLIC_PLAYER_SELECT },
          playerB: { select: PUBLIC_PLAYER_SELECT },
        },
      },
      tiebreaks: { orderBy: { id: 'asc' } },
    },
  },
} as const satisfies Prisma.TournamentInclude;

export type TournamentDetailRow = Prisma.TournamentGetPayload<{ include: typeof TOURNAMENT_DETAIL_INCLUDE }>;
type PlayerRow = Prisma.PlayerGetPayload<{ select: typeof PUBLIC_PLAYER_SELECT }>;
type MatchRow = TournamentDetailRow['phases'][number]['matches'][number];

export interface PublicPlayerView {
  id: number;
  name: string;
  city: string;
  photoUrl: string | null;
}

export interface MatchSideView {
  player: PublicPlayerView | null;
  /** Nombre del jugador o lugar "por definir": "1º Grupo A", "Ganador P3"… */
  label: string;
  sourceType: string;
  /** Partida de la que sale (Ganador/Perdedor P…), para dibujar el cuadro. */
  sourceMatchId: number | null;
  /** Distancia de este jugador en la partida (con hándicap, la propia). */
  target: number | null;
  /** Ventaja inicial por hándicap (distancia más alta − la propia). Nunca cuenta para estadísticas. */
  advantage: number;
  /** El jugador se retiró del torneo. */
  withdrawn: boolean;
  /** Posición de siembra/clasificación (1=mejor clasificado, 32=peor). Solo en fases eliminatorias. */
  rank: number | null;
}

export interface MatchView {
  id: number;
  order: number | null;
  round: number | null;
  roundName: string | null;
  leg: number | null;
  groupId: number | null;
  status: string;
  scheduledAt: Date | null;
  startedAt: Date | null;
  playedAt: Date | null;
  venueName: string | null;
  tableNumber: number | null;
  /** Para controlar ediciones simultáneas (se envía al cargar el resultado). */
  updatedAt: Date;
  a: MatchSideView;
  b: MatchSideView;
  result: {
    caromsA: number | null;
    caromsB: number | null;
    /** Quién salió con la blanca (null = resultado anterior a este dato o sin resultado). */
    breakSide: 'A' | 'B' | null;
    inningsA: number | null;
    inningsB: number | null;
    highRunA: number | null;
    highRunB: number | null;
    highRunInningA: number | null;
    highRunInningB: number | null;
    tiebreakA: number | null;
    tiebreakB: number | null;
    winnerId: number | null;
    /** null = sin ganador (empate o partida sin terminar). */
    winnerSide: 'A' | 'B' | null;
    outcome: 'NORMAL' | 'WO' | 'RETIRO' | null;
    outcomeNote: string | null;
    isAutomatic: boolean;
    /** Foto de la planilla: SOLO en las vistas del panel (ADMIN / SUPER_ADMIN), nunca en las públicas. */
    sheetPhotoUrl?: string | null;
  };
}

export interface StandingView extends StandingRow {
  player: PublicPlayerView;
  /** Clasifica directo o como "mejor tercero" (provisional mientras no termina el grupo/fase). */
  qualification: 'DIRECTO' | 'MEJOR_POSICION' | null;
  qualificationConfirmed: boolean;
}

export interface OverallStandingView {
  position: number;
  playerId: number;
  player: PublicPlayerView;
  groupId: number;
  groupName: string;
  groupPosition: number;
  points: number;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  caromsFor: number;
  caromsAgainst: number;
  caromDiff: number;
  innings: number;
  average: number;
  highRun: number;
  highRunInning: number | null;
  bestMatchAverage: number;
  eligible: boolean;
  withdrawn: boolean;
  qualification: 'DIRECTO' | 'MEJOR_POSICION' | null;
  qualificationConfirmed: boolean;
  seed: number | null;
  tieUnresolved: boolean;
}

export const dateOnly = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

export function formatSummary(config: TournamentConfig, playerCount: number): string {
  const { summary } = validateTournamentConfig(config, playerCount || null);
  return summary.phases.map((p) => p.description).join(' → ');
}

export function toPublicPlayer(storage: StorageService, p: PlayerRow): PublicPlayerView {
  return { id: p.id, name: p.name, city: p.city, photoUrl: p.photoKey ? storage.publicUrl(p.photoKey) : null };
}

interface MatchContext {
  settings: PhaseSettings;
  ownTarget: Map<number, number | null>;
  withdrawn: Set<number>;
  includePrivate: boolean;
}

function toMatchView(storage: StorageService, m: MatchRow, ctx: MatchContext): MatchView {
  const rules = ctx.settings.rules;
  const known = m.playerAId !== null && m.playerBId !== null;
  const mc = {
    targetA: targetFor(rules, ctx.ownTarget.get(m.playerAId ?? -1)),
    targetB: targetFor(rules, ctx.ownTarget.get(m.playerBId ?? -1)),
  };
  const adv = advantages(mc);
  const side = (s: 'A' | 'B'): MatchSideView => {
    const slot = m.slots.find((x) => x.side === s);
    const player = s === 'A' ? m.playerA : m.playerB;
    return {
      player: player ? toPublicPlayer(storage, player) : null,
      label: player?.name ?? slot?.label ?? 'Por definir',
      sourceType: slot?.sourceType ?? 'PLAYER',
      sourceMatchId: slot?.sourceMatchId ?? null,
      target: player ? (s === 'A' ? mc.targetA : mc.targetB) : null,
      advantage: known ? adv[s] : 0,
      withdrawn: player ? ctx.withdrawn.has(player.id) : false,
      rank: slot?.sourceType === 'QUALIFIER' ? (slot.rank ?? null) : null,
    };
  };
  const winnerSide =
    m.winnerId === null ? null : m.winnerId === m.playerAId ? 'A' : m.winnerId === m.playerBId ? 'B' : null;
  return {
    id: m.id,
    order: m.order,
    round: m.round,
    roundName: m.roundName,
    leg: m.leg,
    groupId: m.groupId,
    status: m.status,
    scheduledAt: m.scheduledAt,
    startedAt: m.startedAt,
    playedAt: m.playedAt,
    venueName: m.venueName ?? null,
    tableNumber: m.tableNumber,
    updatedAt: m.updatedAt,
    a: side('A'),
    b: side('B'),
    result: {
      caromsA: m.caromsA,
      caromsB: m.caromsB,
      breakSide: m.breakSide,
      inningsA: m.inningsA,
      inningsB: m.inningsB,
      highRunA: m.highRunA,
      highRunB: m.highRunB,
      highRunInningA: m.highRunInningA,
      highRunInningB: m.highRunInningB,
      tiebreakA: m.tiebreakA,
      tiebreakB: m.tiebreakB,
      winnerId: m.winnerId,
      winnerSide,
      outcome: m.outcome,
      outcomeNote: m.outcomeNote,
      isAutomatic: m.isAutomatic,
      ...(ctx.includePrivate ? { sheetPhotoUrl: m.sheetPhotoKey ? storage.publicUrl(m.sheetPhotoKey) : null } : {}),
    },
  };
}

/** Agrupa partidas consecutivas con el mismo nombre de ronda (Jornada 1, Cuartos, Tercer puesto, Final…). */
function toRounds(matches: MatchView[]) {
  const rounds: { round: number | null; name: string; matches: MatchView[] }[] = [];
  for (const m of matches) {
    const name = m.roundName ?? 'Partidas';
    const last = rounds.at(-1);
    if (last && last.name === name) last.matches.push(m);
    else rounds.push({ round: m.round, name, matches: [m] });
  }
  return rounds;
}

/** Detalle público de un torneo: fases, grupos con tabla de posiciones, partidas y rondas del cuadro. */
export interface DetailOptions {
  /** true = vista del panel: incluye datos privados (foto de la planilla de cada partida). */
  includePrivate?: boolean;
  state?: TournamentState;
}

export function toTournamentDetail(storage: StorageService, t: TournamentDetailRow, opts: DetailOptions = {}) {
  const state = opts.state;
  const config = t.config as unknown as TournamentConfig;
  const st = state ?? computeTournamentState(toStateInput(t));
  const ownTarget = new Map(t.players.map((p) => [p.playerId, p.targetPoints]));
  const withdrawn = new Set(t.players.filter((p) => p.withdrawnAt !== null).map((p) => p.playerId));
  const playerViews = new Map<number, PublicPlayerView>();
  for (const phase of t.phases) {
    for (const g of phase.groups) {
      for (const gp of g.players) playerViews.set(gp.tournamentPlayer.player.id, toPublicPlayer(storage, gp.tournamentPlayer.player));
    }
  }
  const nameOf = new Map(t.players.map((p) => [p.playerId, p.player.name]));

  return {
    id: t.id,
    name: t.name,
    description: t.description,
    venue: t.venue,
    venues: t.venues ?? null,
    coverPhotoUrl: t.coverPhotoKey ? storage.publicUrl(t.coverPhotoKey) : null,
    startDate: dateOnly(t.startDate),
    endDate: dateOnly(t.endDate),
    status: t.status,
    playerCount: t._count.players,
    formatSummary: formatSummary(config, t._count.players),
    config,
    hasFixture: t.fixtureGeneratedAt !== null,
    /** Empates que ningún criterio separó: un ADMIN debe fijar el orden (sorteo / partida extra). */
    unresolvedTies: st.unresolvedTies.map((tie) => ({
      ...tie,
      players: tie.playerIds.map((id) => ({ id, name: nameOf.get(id) ?? `Jugador ${id}` })),
    })),
    phases: t.phases.map((phase) => {
      const settings = phase.settings as unknown as PhaseSettings;
      const ctx: MatchContext = { settings, ownTarget, withdrawn, includePrivate: !!opts.includePrivate };
      const matches = phase.matches.map((m) => toMatchView(storage, m, ctx));
      const qualification = st.qualification.get(phase.id);
      const leagueQualifiers = phase.type === 'TODOS_CONTRA_TODOS' ? (settings.qualification?.qualifiers ?? 0) : 0;
      const overallStandings: OverallStandingView[] =
        phase.type === 'GRUPOS'
          ? computeOverallStandings({
            groups: phase.groups.map((g) => ({
              groupId: g.id,
              groupName: g.name,
              members: g.players.map((gp) => ({
                playerId: gp.tournamentPlayer.player.id,
                name: gp.tournamentPlayer.player.name ?? `Jugador ${gp.tournamentPlayer.player.id}`,
                seed: gp.tournamentPlayer.seed,
                withdrawn: withdrawn.has(gp.tournamentPlayer.player.id),
                withdrewBeforeNextPhase: false,
              })),
              standings: st.groups.get(g.id) ?? { rows: [], complete: false, ties: [] },
            })),
            tiebreakers: settings.rules.tiebreakers,
            qualification,
            // La siembra "Clasificado nº k" solo existe si un cuadro RANKED toma clasificados de esta fase
            showSeed: t.phases.some((p) =>
              p.matches.some((m) => m.slots.some((sl) => sl.sourceType === 'QUALIFIER' && sl.sourcePhaseId === phase.id)),
            ),
          }).map((row) => ({
            ...row,
            player: playerViews.get(row.playerId) ?? {
              id: row.playerId,
              name: nameOf.get(row.playerId) ?? '',
              city: '',
              photoUrl: null,
            },
          }))
          : [];
      return {
        id: phase.id,
        order: phase.order,
        name: phase.name,
        type: phase.type,
        settings: phase.settings,
        overallStandings,
        groups: phase.groups.map((g) => {
          const standings = st.groups.get(g.id);
          return {
            id: g.id,
            name: g.name,
            complete: standings?.complete ?? false,
            players: g.players
              .map((gp) => ({
                enrollmentId: gp.tournamentPlayer.id,
                seed: gp.tournamentPlayer.seed,
                targetPoints: gp.tournamentPlayer.targetPoints,
                player: toPublicPlayer(storage, gp.tournamentPlayer.player),
              }))
              .sort((a, b) => (a.seed ?? 999) - (b.seed ?? 999) || a.player.name.localeCompare(b.player.name, 'es')),
            standings: (standings?.rows ?? []).map((row): StandingView => {
              let mark: StandingView['qualification'] = null;
              let confirmed = false;
              if (qualification) {
                mark = qualification.qualified.get(row.playerId) ?? null;
                confirmed =
                  mark === null
                    ? false
                    : mark === 'DIRECTO'
                      ? !!standings?.complete && !row.tieUnresolved
                      : qualification.complete && !row.tieUnresolved;
              } else if (leagueQualifiers > 0 && row.eligible && row.position <= leagueQualifiers) {
                mark = 'DIRECTO';
                confirmed = !!standings?.complete && !row.tieUnresolved;
              }
              return {
                ...row,
                player: playerViews.get(row.playerId) ?? { id: row.playerId, name: nameOf.get(row.playerId) ?? '', city: '', photoUrl: null },
                qualification: mark,
                qualificationConfirmed: confirmed,
              };
            }),
          };
        }),
        matches,
        rounds: toRounds(matches),
      };
    }),
  };
}

/** Qué acciones permite el estado actual (el panel lo usa para mostrar u ocultar botones). */
export function allowedActions(status: TournamentStatus, ctx: { hasFixture: boolean; playedMatches: number; pendingMatches: number }) {
  const actions: TournamentAction[] = [
    'editInfo', 'editConfig', 'enroll', 'generateFixture', 'discardFixture', 'moveGroupPlayers', 'delete',
    'scheduleMatches', 'enterResults', 'retirePlayers',
  ];
  const result = Object.fromEntries(
    actions.map((a) => [a, checkAction(a, status, ctx) === null]),
  ) as Record<TournamentAction, boolean>;
  if (!ctx.hasFixture) result.discardFixture = false;
  return {
    ...result,
    transitions: TRANSITIONS[status].map((to) => {
      const violation = checkTransition(status, to, ctx);
      return { to, allowed: violation === null, reason: violation?.message ?? null };
    }),
  };
}
