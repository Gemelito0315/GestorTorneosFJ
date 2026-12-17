/**
 * Arma las respuestas de la API de torneos (público y panel) a partir de Prisma.
 * Lo público NUNCA incluye datos de cuentas: los jugadores usan PUBLIC_PLAYER_SELECT.
 */
import type { Prisma } from '../generated/prisma/client.js';
import { PUBLIC_PLAYER_SELECT } from '../players/players.service.js';
import type { StorageService } from '../storage/storage.service.js';
import { type PlayerCategory, readCategoryDistances } from './engine/categories.js';
import { type AdjustmentRound, adjustmentRound } from './engine/bracket.js';
import { compareShifts, shiftTables, tableWarning } from './engine/shifts.js';
import { type PhaseSettings, countQualifiers } from './engine/build-fixture.js';
import { AUTO_ENTRANTS, type TournamentConfig } from './engine/config.types.js';
import { validateTournamentConfig } from './engine/config-validator.js';
import { advantages, targetFor } from './engine/match-result.js';
import { computeOverallStandings, observationFor, type StandingRow } from './engine/standings.js';
import { type TournamentState, computeTournamentState } from './engine/tournament-state.js';
import { toStateInput } from './tournament-sync.js';
import {
  TRANSITIONS,
  type TournamentAction,
  type TournamentStatus,
  checkAction,
  checkTransition,
} from './engine/tournament-policy.js';

/**
 * Partida "jugada": EN_JUEGO o terminada A MANO. Los resultados automáticos (W.O. por ausencia, retiro o
 * lugar vacante) no cuentan: los recalcula el sync y no deben bloquear volver a borrador, regenerar el
 * fixture, la tabla de distancias ni la categoría del rival de un ausente.
 */
export const MANUALLY_PLAYED = {
  OR: [{ status: 'EN_JUEGO' }, { status: 'FINALIZADA', isAutomatic: false }],
} as const satisfies Prisma.MatchWhereInput;

/** Grupos por número global (Grupo 2 antes que Grupo 10) y, sin turnos, por nombre (Grupo A, B…). */
export const GROUP_ORDER = [{ number: { sort: 'asc', nulls: 'last' } }, { name: 'asc' }] as const satisfies Prisma.GroupOrderByWithRelationInput[];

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
      shiftId: true,
      checkInStatus: true,
      player: { select: { name: true } },
    },
  },
  shifts: { orderBy: [{ startsAt: 'asc' }, { id: 'asc' }] },
  phases: {
    orderBy: { order: 'asc' },
    include: {
      groups: {
        orderBy: GROUP_ORDER,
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
          sets: { orderBy: { setNumber: 'asc' } },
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
  category: PlayerCategory | null;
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
  /** El jugador no se presentó (check-in AUSENTE). */
  absent: boolean;
  /** Posición de siembra/clasificación (1=mejor clasificado, 32=peor). Solo en fases eliminatorias. */
  rank: number | null;
}

export interface MatchSetView {
  id: number;
  setNumber: number;
  breakSide: 'A' | 'B';
  caromsA: number;
  caromsB: number;
  inningsA: number;
  inningsB: number;
  highRunA: number;
  highRunB: number;
  highRunInningA: number | null;
  highRunInningB: number | null;
  tiebreakA: number | null;
  tiebreakB: number | null;
  winnerId: number | null;
  winnerSide: 'A' | 'B' | null;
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
    setsA: number | null;
    setsB: number | null;
    setTiebreakAction: string | null;
    sets: MatchSetView[];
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
  /** Columna OBSERVACIÓN: "Directo a ronda de 64", "Ronda de ajuste", "Eliminado", "No se presentó" (null = aún no se sabe). */
  observation: string | null;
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
  setsWon: number;
  setsLost: number;
  setDiff: number;
  innings: number;
  average: number;
  highRun: number;
  highRunInning: number | null;
  bestMatchAverage: number;
  eligible: boolean;
  withdrawn: boolean;
  absent: boolean;
  qualification: 'DIRECTO' | 'MEJOR_POSICION' | null;
  qualificationConfirmed: boolean;
  observation: string | null;
  seed: number | null;
  tieUnresolved: boolean;
}

// ─────────────────────────── Cuadro con "los que clasifiquen" ───────────────────────────

/** Fase tal como la necesita autoBracketInfo (sirve para el detalle y para la transacción del servicio). */
export interface AutoBracketPhase {
  id: number;
  order: number;
  name: string;
  settings: unknown;
  groups: { playerIds: number[] }[];
  matches: { status: string; isAutomatic: boolean }[];
}

export interface AutoBracketInfo {
  /** Fase de eliminación con `entrants: 'AUTO'`. */
  phaseId: number;
  phaseIndex: number;
  phaseName: string;
  /** Lugares del cuadro generado ahora (null = todavía no hay cuadro). */
  entrants: number | null;
  /** Los que clasifican hoy: Σ min(clasificados por grupo, elegibles del grupo) + mejores N.º. */
  qualifiers: number;
  /** Ronda de ajuste con los clasificados de hoy. */
  adjustment: AdjustmentRound | null;
  /** El cuadro tiene tantos lugares como clasificados hay hoy. */
  upToDate: boolean;
  /** Partidas de la eliminación EN_JUEGO o terminadas a mano (impiden rehacer el cuadro). */
  playedMatches: number;
}

/** null = el formato no tiene una eliminación con "los que clasifiquen" o todavía no hay fixture. */
export function autoBracketInfo(
  config: TournamentConfig,
  phases: readonly AutoBracketPhase[],
  /** Retirados y ausentes (outPlayerIds). */
  withdrawn: ReadonlySet<number>,
): AutoBracketInfo | null {
  const phaseIndex = config.phases.findIndex((p) => p.type === 'ELIMINACION' && p.entrants === AUTO_ENTRANTS);
  if (phaseIndex < 1) return null;
  const ko = phases.find((p) => p.order === phaseIndex + 1);
  const prev = phases.find((p) => p.order === phaseIndex);
  if (!ko || !prev) return null;
  const q = (prev.settings as PhaseSettings).qualification ?? {};
  const eligible = prev.groups.map((g) => g.playerIds.filter((id) => !withdrawn.has(id)).length);
  const qualifiers = countQualifiers(eligible, q.qualifiersPerGroup ?? 0, q.bestRanked ?? null);
  const entrants = (ko.settings as PhaseSettings).bracket?.entrants ?? null;
  return {
    phaseId: ko.id,
    phaseIndex,
    phaseName: ko.name,
    entrants: ko.matches.length ? entrants : null,
    qualifiers,
    adjustment: qualifiers >= 2 ? adjustmentRound(qualifiers) : null,
    upToDate: ko.matches.length > 0 && entrants === qualifiers,
    playedMatches: ko.matches.filter((m) => m.status === 'EN_JUEGO' || (m.status === 'FINALIZADA' && !m.isAutomatic)).length,
  };
}

export const dateOnly = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

/**
 * Resumen del formato ("6 grupos de 3 · … → Entran los que clasifiquen (11): …"). Con `phases`, una
 * eliminación con "los que clasifiquen" ya generada muestra los lugares REALES de su cuadro (con retiros
 * no coincide con lo que da el formato con todos los inscritos).
 */
export function formatSummary(
  config: TournamentConfig,
  playerCount: number,
  phases: readonly { order: number; settings: unknown }[] = [],
): string {
  const autoKnockoutEntrants = new Map<number, number>();
  config.phases.forEach((p, index) => {
    if (p.type !== 'ELIMINACION' || p.entrants !== AUTO_ENTRANTS) return;
    const bracket = (phases.find((ph) => ph.order === index + 1)?.settings as PhaseSettings | undefined)?.bracket;
    if (bracket) autoKnockoutEntrants.set(index, bracket.entrants);
  });
  const { summary } = validateTournamentConfig(config, playerCount || null, { autoKnockoutEntrants });
  return summary.phases.map((p) => p.description).join(' → ');
}

export function toPublicPlayer(storage: StorageService, p: PlayerRow): PublicPlayerView {
  return { id: p.id, name: p.name, city: p.city, category: p.category, photoUrl: p.photoKey ? storage.publicUrl(p.photoKey) : null };
}

interface MatchContext {
  settings: PhaseSettings;
  ownTarget: Map<number, number | null>;
  withdrawn: Set<number>;
  absent: Set<number>;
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
      absent: player ? ctx.absent.has(player.id) : false,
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
      setsA: m.setsA,
      setsB: m.setsB,
      setTiebreakAction: m.setTiebreakAction,
      sets: (m.sets ?? []).map((s) => ({
        id: s.id,
        setNumber: s.setNumber,
        breakSide: s.breakSide,
        caromsA: s.caromsA,
        caromsB: s.caromsB,
        inningsA: s.inningsA,
        inningsB: s.inningsB,
        highRunA: s.highRunA,
        highRunB: s.highRunB,
        highRunInningA: s.highRunInningA,
        highRunInningB: s.highRunInningB,
        tiebreakA: s.tiebreakA,
        tiebreakB: s.tiebreakB,
        winnerId: s.winnerId,
        winnerSide:
          s.winnerId === null
            ? null
            : s.winnerId === m.playerAId
              ? ('A' as const)
              : s.winnerId === m.playerBId
                ? ('B' as const)
                : null,
      })),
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
  const absent = new Set(t.players.filter((p) => p.withdrawnAt === null && p.checkInStatus === 'AUSENTE').map((p) => p.playerId));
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
    formatSummary: formatSummary(config, t._count.players, t.phases),
    config,
    /** Hándicap: distancia de cada categoría en este torneo (null = sin hándicap). */
    categoryDistances: config.rules.handicap ? readCategoryDistances(t.categoryDistances) : null,
    hasFixture: t.fixtureGeneratedAt !== null,
    /** Empates que ningún criterio separó: un ADMIN debe fijar el orden (sorteo / partida extra). */
    unresolvedTies: st.unresolvedTies.map((tie) => ({
      ...tie,
      players: tie.playerIds.map((id) => ({ id, name: nameOf.get(id) ?? `Jugador ${id}` })),
    })),
    shifts: shiftViews(t),
    phases: t.phases.map((phase) => {
      const settings = phase.settings as unknown as PhaseSettings;
      const ctx: MatchContext = { settings, ownTarget, withdrawn, absent, includePrivate: !!opts.includePrivate };
      const matches = phase.matches.map((m) => toMatchView(storage, m, ctx));
      const qualification = st.qualification.get(phase.id);
      // OBSERVACIÓN: solo si la fase siguiente es un cuadro por ranking que toma clasificados de esta
      const nextSettings = t.phases.find((p) => p.order === phase.order + 1)?.settings as PhaseSettings | undefined;
      const bracket = phase.type === 'GRUPOS' && nextSettings?.bracket?.pairing === 'RANKED' ? nextSettings.bracket : null;
      const adj = bracket && bracket.entrants >= 2 ? adjustmentRound(bracket.entrants) : null;
      const observation = (playerId: number, groupId: number) =>
        absent.has(playerId)
          ? 'No se presentó'
          : qualification && adj
            ? observationFor(playerId, qualification, adj, { groupPhaseComplete: qualification.complete, groupId })
            : null;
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
                absent: absent.has(gp.tournamentPlayer.player.id),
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
            observation: observation(row.playerId, row.groupId),
            player: playerViews.get(row.playerId) ?? {
              id: row.playerId,
              name: nameOf.get(row.playerId) ?? '',
              city: '',
              category: null,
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
            shiftId: g.shiftId,
            number: g.number,
            table: groupTable(g, phase.groups),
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
                player: playerViews.get(row.playerId) ?? { id: row.playerId, name: nameOf.get(row.playerId) ?? '', city: '', category: null, photoUrl: null },
                qualification: mark,
                qualificationConfirmed: confirmed,
                observation: observation(row.playerId, g.id),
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

// ─────────────────────────── Turnos ───────────────────────────

type GroupTableRow = { id: number; shiftId: number | null; number: number | null; venueName: string | null; tableNumber: number | null };

export interface GroupTableView {
  venueName: string | null;
  tableNumber: number;
  /** 1 = primer grupo de la mesa en su turno; 2 = juega después de `after`… */
  turn: number;
  /** Grupo que juega antes en la misma mesa (null si es el primero). */
  after: string | null;
}

/** Mesa del grupo y, si la comparte con otro grupo del turno, en qué orden juega. */
function groupTable(g: GroupTableRow & { name: string }, all: readonly (GroupTableRow & { name: string })[]): GroupTableView | null {
  if (g.tableNumber === null) return null;
  const sameTable = all
    .filter((x) => x.shiftId === g.shiftId && x.tableNumber === g.tableNumber && x.venueName === g.venueName)
    .sort((a, b) => (a.number ?? 0) - (b.number ?? 0) || a.id - b.id);
  const index = sameTable.findIndex((x) => x.id === g.id);
  return { venueName: g.venueName, tableNumber: g.tableNumber, turn: index + 1, after: index > 0 ? sameTable[index - 1].name : null };
}

export interface ShiftView {
  id: number;
  startsAt: Date;
  /** Mesas por sede, con el nombre de la sede. */
  tables: { venueId: string; venueName: string | null; tables: number[] }[];
  tableCount: number;
  groupsDrawnAt: Date | null;
  /** Inscritos del turno sin retirar. */
  playerCount: number;
  /** Check-in de los inscritos sin retirar (los ausentes no entran al sorteo). */
  checkIn: CheckInCounts;
  /** Cuándo se cerró el check-in (null = abierto). */
  checkInClosedAt: Date | null;
  groupCount: number;
  /** Números de grupo del turno (primero y último), null si no está sorteado. */
  groupRange: { first: number; last: number } | null;
  /** Hay más grupos que mesas: "10 grupos y 8 mesas: 2 grupos comparten mesa…". */
  tableWarning: string | null;
  /** Alguna partida del turno EN_JUEGO o terminada a mano: ya no se re-sortea ni se mueven jugadores. */
  started: boolean;
}

type ShiftSource = Pick<TournamentDetailRow, 'shifts' | 'players' | 'venues'> & {
  phases: {
    order: number;
    groups: { id: number; shiftId: number | null; number: number | null }[];
    matches: { groupId: number | null; status: string; isAutomatic: boolean }[];
  }[];
};

export function shiftViews(t: ShiftSource): ShiftView[] {
  const venues = (Array.isArray(t.venues) ? t.venues : []) as unknown as { id: string; name: string }[];
  const first = t.phases.find((p) => p.order === 1);
  const groups = first?.groups ?? [];
  const startedGroups = new Set(
    (first?.matches ?? [])
      .filter((m) => m.status === 'EN_JUEGO' || (m.status === 'FINALIZADA' && !m.isAutomatic))
      .map((m) => m.groupId),
  );
  return [...t.shifts].sort(compareShifts).map((s) => {
    const raw = (Array.isArray(s.tables) ? s.tables : []) as unknown as { venueId: string; tables: number[] }[];
    const tableCount = shiftTables(raw, venues).length;
    const own = groups.filter((g) => g.shiftId === s.id && g.number !== null).map((g) => g.number!);
    return {
      id: s.id,
      startsAt: s.startsAt,
      tables: raw.map((r) => ({ ...r, venueName: venues.find((v) => v.id === r.venueId)?.name ?? null })),
      tableCount,
      groupsDrawnAt: s.groupsDrawnAt,
      playerCount: t.players.filter((p) => p.shiftId === s.id && p.withdrawnAt === null).length,
      checkIn: checkInCounts(t.players.filter((p) => p.shiftId === s.id)),
      checkInClosedAt: s.checkInClosedAt,
      groupCount: own.length,
      groupRange: own.length ? { first: Math.min(...own), last: Math.max(...own) } : null,
      tableWarning: tableWarning(own.length, tableCount),
      started: groups.some((g) => g.shiftId === s.id && startedGroups.has(g.id)),
    };
  });
}

export interface CheckInCounts {
  present: number;
  absent: number;
  pending: number;
}

/** Presentes / ausentes / sin confirmar entre los inscritos sin retirar. */
export function checkInCounts(players: readonly { withdrawnAt: Date | null; checkInStatus: string }[]): CheckInCounts {
  const active = players.filter((p) => p.withdrawnAt === null);
  return {
    present: active.filter((p) => p.checkInStatus === 'PRESENTE').length,
    absent: active.filter((p) => p.checkInStatus === 'AUSENTE').length,
    pending: active.filter((p) => p.checkInStatus === 'PENDIENTE').length,
  };
}

/** Jugadores que no pueden jugar: retirados o ausentes (no cuentan como clasificables). */
export function outPlayerIds(players: readonly { playerId: number; withdrawnAt: Date | null; checkInStatus: string }[]): Set<number> {
  return new Set(players.filter((p) => p.withdrawnAt !== null || p.checkInStatus === 'AUSENTE').map((p) => p.playerId));
}

/** Turnos del torneo: cuántos hay, cuántos con inscritos faltan por sortear y cuántos inscritos no tienen turno. */
export interface ShiftStatus {
  count: number;
  pendingShifts: number;
  unassigned: number;
}

export function shiftStatus(
  shifts: readonly { id: number; groupsDrawnAt: Date | null }[],
  players: readonly { shiftId: number | null; withdrawnAt: Date | null; checkInStatus: string }[],
): ShiftStatus {
  // Los ausentes no se sortean: un turno con todos ausentes no queda "pendiente"
  const active = players.filter((p) => p.withdrawnAt === null && p.checkInStatus !== 'AUSENTE');
  return {
    count: shifts.length,
    pendingShifts: shifts.filter((s) => s.groupsDrawnAt === null && active.some((p) => p.shiftId === s.id)).length,
    unassigned: shifts.length ? active.filter((p) => p.shiftId === null).length : 0,
  };
}

/** Qué acciones permite el estado actual (el panel lo usa para mostrar u ocultar botones). */
export function allowedActions(
  status: TournamentStatus,
  ctx: {
    hasFixture: boolean;
    playedMatches: number;
    pendingMatches: number;
    autoBracket?: AutoBracketInfo | null;
    shifts?: ShiftStatus | null;
    /** El torneo usa hándicap (tabla de distancias y categorías). */
    handicap?: boolean;
  },
) {
  const actions: TournamentAction[] = [
    'editInfo', 'editConfig', 'enroll', 'enrollInShift', 'generateFixture', 'discardFixture', 'generateBracket',
    'moveGroupPlayers', 'delete', 'scheduleMatches', 'enterResults', 'retirePlayers', 'manageShifts', 'drawShift',
    'editCategoryDistances', 'changeCategory', 'checkIn',
  ];
  const result = Object.fromEntries(
    actions.map((a) => [
      a,
      // Rehacer el cuadro solo mira las partidas de la eliminación
      checkAction(a, status, a === 'generateBracket' ? { playedMatches: ctx.autoBracket?.playedMatches ?? 0 } : ctx) === null,
    ]),
  ) as Record<TournamentAction, boolean>;
  if (!ctx.hasFixture) result.discardFixture = false;
  if (!ctx.handicap) {
    result.editCategoryDistances = false;
    result.changeCategory = false;
  }
  if (!ctx.hasFixture || !ctx.autoBracket || ctx.autoBracket.qualifiers < 2) result.generateBracket = false;
  if (ctx.shifts?.count) {
    // Con turnos se inscribe en turnos sin sortear (también PROGRAMADO/EN_CURSO) y los grupos salen del sorteo
    result.enroll = result.enrollInShift;
    // Mover jugadores: entre grupos del mismo turno mientras el turno no empezó (lo revisa el servicio)
    result.moveGroupPlayers = result.drawShift && ctx.hasFixture;
    if (!ctx.hasFixture) result.drawShift = false;
    if (ctx.shifts.pendingShifts || ctx.shifts.unassigned) result.generateBracket = false;
  } else {
    result.enrollInShift = false;
    result.drawShift = false;
  }
  return {
    ...result,
    transitions: TRANSITIONS[status].map((to) => {
      const violation = checkTransition(status, to, ctx);
      return { to, allowed: violation === null, reason: violation?.message ?? null };
    }),
  };
}
