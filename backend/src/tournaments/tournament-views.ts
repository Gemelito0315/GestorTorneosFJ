/**
 * Arma las respuestas de la API de torneos (público y panel) a partir de Prisma.
 * Lo público NUNCA incluye datos de cuentas: los jugadores usan PUBLIC_PLAYER_SELECT.
 */
import type { Prisma } from '../generated/prisma/client.js';
import { PUBLIC_PLAYER_SELECT } from '../players/players.service.js';
import type { StorageService } from '../storage/storage.service.js';
import type { TournamentConfig } from './engine/config.types.js';
import { validateTournamentConfig } from './engine/config-validator.js';
import {
  TRANSITIONS,
  type TournamentAction,
  type TournamentStatus,
  checkAction,
  checkTransition,
} from './engine/tournament-policy.js';

export const TOURNAMENT_DETAIL_INCLUDE = {
  _count: { select: { players: true } },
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
  tableNumber: number | null;
  a: MatchSideView;
  b: MatchSideView;
  result: {
    caromsA: number | null;
    caromsB: number | null;
    innings: number | null;
    highRunA: number | null;
    highRunB: number | null;
    winnerId: number | null;
  };
}

export const dateOnly = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

export function formatSummary(config: TournamentConfig, playerCount: number): string {
  const { summary } = validateTournamentConfig(config, playerCount || null);
  return summary.phases.map((p) => p.description).join(' → ');
}

export function toPublicPlayer(storage: StorageService, p: PlayerRow): PublicPlayerView {
  return { id: p.id, name: p.name, city: p.city, photoUrl: p.photoKey ? storage.publicUrl(p.photoKey) : null };
}

function toMatchView(storage: StorageService, m: MatchRow): MatchView {
  const side = (s: 'A' | 'B'): MatchSideView => {
    const slot = m.slots.find((x) => x.side === s);
    const player = s === 'A' ? m.playerA : m.playerB;
    return {
      player: player ? toPublicPlayer(storage, player) : null,
      label: player?.name ?? slot?.label ?? 'Por definir',
      sourceType: slot?.sourceType ?? 'PLAYER',
      sourceMatchId: slot?.sourceMatchId ?? null,
    };
  };
  return {
    id: m.id,
    order: m.order,
    round: m.round,
    roundName: m.roundName,
    leg: m.leg,
    groupId: m.groupId,
    status: m.status,
    scheduledAt: m.scheduledAt,
    tableNumber: m.tableNumber,
    a: side('A'),
    b: side('B'),
    result: {
      caromsA: m.caromsA,
      caromsB: m.caromsB,
      innings: m.innings,
      highRunA: m.highRunA,
      highRunB: m.highRunB,
      winnerId: m.winnerId,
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

/** Detalle público de un torneo: fases, grupos con jugadores, partidas y rondas del cuadro. */
export function toTournamentDetail(storage: StorageService, t: TournamentDetailRow) {
  const config = t.config as unknown as TournamentConfig;
  return {
    id: t.id,
    name: t.name,
    description: t.description,
    venue: t.venue,
    startDate: dateOnly(t.startDate),
    endDate: dateOnly(t.endDate),
    status: t.status,
    playerCount: t._count.players,
    formatSummary: formatSummary(config, t._count.players),
    config,
    hasFixture: t.fixtureGeneratedAt !== null,
    phases: t.phases.map((phase) => {
      const matches = phase.matches.map((m) => toMatchView(storage, m));
      return {
        id: phase.id,
        order: phase.order,
        name: phase.name,
        type: phase.type,
        settings: phase.settings,
        groups: phase.groups.map((g) => ({
          id: g.id,
          name: g.name,
          players: g.players
            .map((gp) => ({
              enrollmentId: gp.tournamentPlayer.id,
              seed: gp.tournamentPlayer.seed,
              targetPoints: gp.tournamentPlayer.targetPoints,
              player: toPublicPlayer(storage, gp.tournamentPlayer.player),
            }))
            .sort((a, b) => (a.seed ?? 999) - (b.seed ?? 999) || a.player.name.localeCompare(b.player.name, 'es')),
        })),
        matches,
        rounds: toRounds(matches),
      };
    }),
  };
}

/** Qué acciones permite el estado actual (el panel lo usa para mostrar u ocultar botones). */
export function allowedActions(status: TournamentStatus, ctx: { hasFixture: boolean; playedMatches: number; pendingMatches: number }) {
  const actions = ['editInfo', 'editConfig', 'enroll', 'generateFixture', 'discardFixture', 'moveGroupPlayers', 'delete'] as const;
  const result = Object.fromEntries(
    actions.map((a: TournamentAction) => [a, checkAction(a, status, ctx) === null]),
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
