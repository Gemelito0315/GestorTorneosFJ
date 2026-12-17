// Tipos compartidos con el backend (ver backend/src/auth y backend/src/users).

export type Role = 'SUPER_ADMIN' | 'ADMIN' | 'PLAYER';

export interface AuthUser {
  id: number;
  email: string;
  role: Role;
  mustChangePassword: boolean;
  playerId: number | null;
}

export interface LoginResponse {
  accessToken: string;
  expiresIn: string;
  user: AuthUser;
}

/** Formato único de error de la API (AllExceptionsFilter del backend). */
export interface ApiErrorBody {
  statusCode: number;
  error: string;
  code: string;
  message: string;
  details?: string[];
  path: string;
  timestamp: string;
}

export interface AdminUser {
  id: number;
  email: string;
  role: Role;
  isActive: boolean;
  mustChangePassword: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreatedAdmin extends AdminUser {
  temporaryPassword: string;
}

// ─────────────── Jugadores ───────────────

/** Respuesta paginada estándar de la API. */
export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

/** Categorías de jugador, de menor a mayor (ver `shared/player-category.ts`). */
export type PlayerCategory = 'ESPECIAL' | 'TERCERA' | 'SEGUNDA' | 'SEGUNDA_ASCENSO' | 'PRIMERA' | 'ELITE';

/** Hándicap: distancia de cada categoría en un torneo. */
export type CategoryDistances = Record<PlayerCategory, number>;

/** Perfil público (nunca trae email ni datos de cuenta). */
export interface PublicPlayer {
  id: number;
  name: string;
  city: string;
  /** Categoría actual (pública). null = sin categoría. */
  category?: PlayerCategory | null;
  photoUrl: string | null;
}

export interface PlayerAccount {
  userId: number;
  email: string;
  isActive: boolean;
  mustChangePassword: boolean;
}

export interface AdminPlayer extends PublicPlayer {
  account: PlayerAccount | null;
  createdAt: string;
  updatedAt: string;
}

export interface PlayerWithPassword {
  player: AdminPlayer;
  temporaryPassword?: string;
}

export interface City {
  name: string;
  count: number;
}

// ─────────────── Torneos (ver backend/src/tournaments) ───────────────

export type TournamentStatus = 'BORRADOR' | 'PROGRAMADO' | 'EN_CURSO' | 'FINALIZADO';
export type PhaseType = 'GRUPOS' | 'TODOS_CONTRA_TODOS' | 'ELIMINACION';
export type Tiebreaker =
  | 'POINTS'
  | 'WINS'
  | 'HEAD_TO_HEAD'
  | 'SET_DIFFERENCE'
  | 'GENERAL_AVERAGE'
  | 'HIGH_RUN'
  | 'CAROM_DIFFERENCE';
export type SetTiebreakMode = 'CHOICE' | 'EXTRA_SET' | 'PENALTIES' | 'DRAW';
export type SetTiebreakAction = 'EXTRA_SET' | 'PENALTIES' | 'DRAW';
export type Pairing = 'SEEDED' | 'GROUP_CROSS' | 'RANKED';

export interface TournamentVenue {
  id: string;
  name: string;
  city?: string | null;
  address?: string | null;
  tableCount: number;
  tables?: number[];
}

export interface Rules {
  distance: number;
  inningsLimit: number | null;
  allowDraws: boolean;
  points: { win: number; draw: number; loss: number };
  tiebreakers: Tiebreaker[];
  handicap: boolean;
  /** Contrasalida. Sin valor: sí en grupos y liga, no en eliminación (ver `hasEqualizingInning`). */
  equalizingInning?: boolean;
  /** Partidas por sets: 1 = partida única; 3 = al mejor de 3; 5 = mejor de 5; 7 = mejor de 7. */
  bestOfSets?: number;
  /** Cómo resolver un empate cuando la serie por sets queda igualada. */
  setTiebreakMode?: SetTiebreakMode;
}

export type RulesOverride = Partial<Omit<Rules, 'points' | 'handicap'>> & {
  points?: Partial<Rules['points']>;
};

interface PhaseBase {
  name: string;
  overrides?: RulesOverride;
}
export interface GroupsPhaseConfig extends PhaseBase {
  type: 'GRUPOS';
  groups: { mode: 'GROUP_COUNT' | 'PLAYERS_PER_GROUP'; value: number };
  legs: 1 | 2;
  qualifiersPerGroup: number;
  bestRanked?: { position: number; count: number } | null;
}
export interface LeaguePhaseConfig extends PhaseBase {
  type: 'TODOS_CONTRA_TODOS';
  legs: 1 | 2;
  qualifiers: number;
}
/** `entrants: 'AUTO'` = entran los que clasifiquen de la fase de grupos (ronda de ajuste si hace falta). */
export const AUTO_ENTRANTS = 'AUTO';

export interface KnockoutPhaseConfig extends PhaseBase {
  type: 'ELIMINACION';
  entrants?: number | typeof AUTO_ENTRANTS | null;
  pairing: Pairing;
  thirdPlaceMatch: boolean;
}
export type PhaseConfig = GroupsPhaseConfig | LeaguePhaseConfig | KnockoutPhaseConfig;

export interface TournamentConfig {
  version: 1;
  rules: Rules;
  phases: PhaseConfig[];
}

export interface TournamentTemplate {
  id: string;
  name: string;
  description: string;
  config: TournamentConfig;
}

export interface ConfigIssue {
  path: string;
  message: string;
  /** Depende de la cantidad de jugadores: no impide crear ni guardar; bloquea al generar el fixture o sortear. */
  deferred?: boolean;
}

export interface PhaseSummary {
  index: number;
  name: string;
  type: PhaseType;
  description: string;
  entrants: number | null;
  qualifiers: number | null;
  matchCount: number | null;
  groupSizes?: number[];
  rounds?: string[];
  byes?: number;
  /** true = la eliminación recibe a los que clasifiquen. */
  autoEntrants?: boolean;
}

export interface ConfigValidation {
  valid: boolean;
  errors: ConfigIssue[];
  warnings: ConfigIssue[];
  summary: { playerCount: number | null; phases: PhaseSummary[]; totalMatches: number | null };
}

export interface TournamentSummary {
  id: number;
  name: string;
  venue: string | null;
  venues?: TournamentVenue[] | null;
  coverPhotoUrl?: string | null;
  startDate: string;
  endDate: string | null;
  status: TournamentStatus;
  playerCount: number;
  formatSummary: string;
  hasFixture: boolean;
}

export type SlotSourceType =
  | 'PLAYER'
  | 'GROUP_POSITION'
  | 'STANDING'
  | 'QUALIFIER'
  | 'MATCH_WINNER'
  | 'MATCH_LOSER';

export interface MatchSide {
  player: PublicPlayer | null;
  /** Nombre del jugador o lugar "por definir" ("1º Grupo A", "Ganador P3"). */
  label: string;
  sourceType: SlotSourceType;
  sourceMatchId: number | null;
  /** Distancia de este jugador en la partida (con hándicap, la propia). */
  target: number | null;
  /** Ventaja inicial por hándicap (0 sin hándicap). Nunca cuenta para estadísticas. */
  advantage: number;
  /** Se retiró del torneo. */
  withdrawn: boolean;
  /** No se presentó (check-in AUSENTE). */
  absent?: boolean;
  /** Posición de siembra/clasificación (1=mejor, 32=peor). Solo en Dieciseisavos de final. */
  rank?: number | null;
}

export type MatchOutcome = 'NORMAL' | 'WO' | 'RETIRO';

export type MatchStatus = 'PENDIENTE' | 'EN_JUEGO' | 'FINALIZADA';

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

export interface TournamentMatch {
  id: number;
  order: number | null;
  round: number | null;
  roundName: string | null;
  leg: number | null;
  groupId: number | null;
  status: MatchStatus;
  scheduledAt: string | null;
  startedAt: string | null;
  playedAt: string | null;
  venueName?: string | null;
  tableNumber: number | null;
  /** Para controlar ediciones simultáneas (se envía al cargar el resultado). */
  updatedAt: string;
  a: MatchSide;
  b: MatchSide;
  result: {
    caromsA: number | null;
    caromsB: number | null;
    /** Quién salió con la blanca (null = resultado anterior a este dato o sin resultado). */
    breakSide: 'A' | 'B' | null;
    /** Entradas de cada jugador (sin contrasalida la amarilla puede tener una menos). */
    inningsA: number | null;
    inningsB: number | null;
    highRunA: number | null;
    highRunB: number | null;
    /** Entrada en que hizo la mayor serie. */
    highRunInningA: number | null;
    highRunInningB: number | null;
    tiebreakA: number | null;
    tiebreakB: number | null;
    setsA?: number | null;
    setsB?: number | null;
    setTiebreakAction?: SetTiebreakAction | null;
    sets?: MatchSetView[];
    winnerId: number | null;
    winnerSide: 'A' | 'B' | null;
    outcome: MatchOutcome | null;
    outcomeNote: string | null;
    isAutomatic: boolean;
    sheetPhotoUrl?: string | null;
  };
}

export interface MatchRound {
  round: number | null;
  name: string;
  matches: TournamentMatch[];
}

export interface GroupMember {
  enrollmentId: number;
  seed: number | null;
  targetPoints: number | null;
  player: PublicPlayer;
}

export interface StandingRow {
  playerId: number;
  player: PublicPlayer;
  position: number;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  points: number;
  caromsFor: number;
  caromsAgainst: number;
  caromDiff: number;
  setsWon?: number;
  setsLost?: number;
  setDiff?: number;
  innings: number;
  /** Promedio general: carambolas ÷ entradas de la fase. */
  average: number;
  highRun: number;
  /** Entrada de la mayor serie (la primera vez que la hizo); null sin serie o sin el dato. */
  highRunInning: number | null;
  /** Mejor promedio en una sola partida (promedio particular). */
  bestMatchAverage: number;
  /** false = se retiró: va al final y no clasifica. */
  eligible: boolean;
  withdrawn: boolean;
  /** No se presentó (check-in AUSENTE): al final, sin clasificar. */
  absent?: boolean;
  tieUnresolved: boolean;
  tieResolvedManually: boolean;
  qualification: 'DIRECTO' | 'MEJOR_POSICION' | null;
  /** false = provisional (el grupo o la fase aún no terminan). */
  qualificationConfirmed: boolean;
  /** Columna OBSERVACIÓN: "Directo a ronda de 64", "Ronda de ajuste", "Eliminado" (null = aún no se sabe). */
  observation?: string | null;
}

/** Mesa de un grupo de un turno; `turn` > 1 = comparte la mesa y juega después de `after`. */
export interface GroupTable {
  venueName: string | null;
  tableNumber: number;
  turn: number;
  after: string | null;
}

export interface TournamentGroup {
  id: number;
  name: string;
  /** Torneos con turnos: turno del grupo, número global y mesa. */
  shiftId?: number | null;
  number?: number | null;
  table?: GroupTable | null;
  /** Todas las partidas del grupo terminadas. */
  complete: boolean;
  players: GroupMember[];
  standings: StandingRow[];
}

/** Fila de la tabla general de una fase de grupos (overallStandings). */
export interface OverallStandingRow extends StandingRow {
  groupId: number;
  groupName: string;
  /** Posición dentro de su grupo. */
  groupPosition: number;
  /** "Clasificado nº k": solo si la fase siguiente es un cuadro RANKED. */
  seed: number | null;
}

export interface UnresolvedTie {
  phaseId: number;
  /** null = empate entre jugadores de distintos grupos. */
  groupId: number | null;
  playerIds: number[];
  players: { id: number; name: string }[];
  from: number;
  to: number;
  affectsQualification: boolean;
}

export interface TournamentPhase {
  id: number;
  order: number;
  name: string;
  type: PhaseType;
  settings: {
    rules?: Rules;
    legs?: 1 | 2;
    bracket?: {
      size: number;
      rounds: number;
      byes: number;
      entrants: number;
      pairing: Pairing;
      thirdPlaceMatch: boolean;
      /** Entran los que clasifiquen: el cuadro se puede rehacer con "Generar cuadro". */
      auto?: boolean;
    };
  };
  groups: TournamentGroup[];
  overallStandings?: OverallStandingRow[];
  matches: TournamentMatch[];
  rounds: MatchRound[];
}

/** Turno de la fase de grupos ("Horarios de grupos"). */
export interface TournamentShift {
  id: number;
  startsAt: string;
  tables: { venueId: string; venueName: string | null; tables: number[] }[];
  tableCount: number;
  /** null = grupos sin sortear. */
  groupsDrawnAt: string | null;
  /** Inscritos del turno (sin los retirados). */
  playerCount: number;
  groupCount: number;
  groupRange: { first: number; last: number } | null;
  /** Más grupos que mesas: "10 grupos y 8 mesas: 2 grupos comparten mesa…". */
  tableWarning: string | null;
  /** Alguna partida del turno empezó: ya no se re-sortea ni se mueven jugadores. */
  started: boolean;
  /** Check-in de los inscritos sin retirar (los ausentes no entran al sorteo). */
  checkIn?: CheckInCounts;
  /** Cuándo se cerró el check-in (null = abierto). */
  checkInClosedAt?: string | null;
}

export interface CheckInCounts {
  present: number;
  absent: number;
  pending: number;
}

/** Check-in del día del torneo: PENDIENTE = sin confirmar. */
export type CheckInStatus = 'PENDIENTE' | 'PRESENTE' | 'AUSENTE';

/** Qué cambia con un check-in (o al cerrarlo). */
export interface CheckInPreview {
  players: { enrollmentId: number; name: string }[];
  /** Partidas que pasan a W.O. automático a favor del rival. */
  walkovers: { matchId: number; label: string; description: string }[];
  /** W.O. automáticos que se deshacen (vuelve a quedar presente). */
  restored: { matchId: number; label: string; description: string }[];
}

export interface TournamentDetail {
  id: number;
  name: string;
  description: string | null;
  venue: string | null;
  venues?: TournamentVenue[] | null;
  coverPhotoUrl?: string | null;
  startDate: string;
  endDate: string | null;
  status: TournamentStatus;
  playerCount: number;
  formatSummary: string;
  config: TournamentConfig;
  /** Hándicap: distancia de cada categoría en este torneo (null = sin hándicap). */
  categoryDistances?: CategoryDistances | null;
  hasFixture: boolean;
  /** Empates que ningún criterio separó: un ADMIN fija el orden. */
  unresolvedTies: UnresolvedTie[];
  /** Turnos de la fase de grupos, en orden cronológico (vacío = torneo sin turnos). */
  shifts?: TournamentShift[];
  phases: TournamentPhase[];
}

export type TournamentAction =
  | 'editInfo'
  | 'editConfig'
  | 'enroll'
  | 'enrollInShift'
  | 'manageShifts'
  | 'drawShift'
  | 'generateFixture'
  | 'discardFixture'
  | 'generateBracket'
  | 'moveGroupPlayers'
  | 'delete'
  | 'scheduleMatches'
  | 'enterResults'
  | 'retirePlayers'
  | 'editCategoryDistances'
  | 'changeCategory'
  | 'checkIn';

export interface Enrollment {
  id: number;
  seed: number | null;
  /** Hándicap: distancia = tabla del torneo[categoría]. */
  targetPoints: number | null;
  /** Hándicap: categoría con la que se inscribió (null = torneo sin hándicap). */
  category: PlayerCategory | null;
  /** Ya jugó (o está jugando) alguna partida del torneo: su categoría queda fija. */
  hasPlayed: boolean;
  createdAt: string;
  withdrawnAt: string | null;
  withdrawReason: string | null;
  /** Turno de grupos (null = torneo sin turnos o sin asignar). */
  shiftId: number | null;
  /** Check-in del día: AUSENTE no entra al sorteo (o sus rivales ganan por W.O.). */
  checkInStatus: CheckInStatus;
  checkedInAt: string | null;
  player: PublicPlayer;
}

/** Ronda de ajuste: B = potencia de 2 ≥ clasificados; directos = B − Q; juegan el ajuste 2Q − B. */
export interface AdjustmentRound {
  bracketSize: number;
  direct: number;
  adjustmentPlayers: number;
  adjustmentMatches: number;
  /** Jugadores de la ronda siguiente al ajuste (64 → "Ronda de 64"). */
  nextRound: number;
}

/** Eliminación con "los que clasifiquen": estado del cuadro frente a los clasificados de hoy. */
export interface AutoBracketInfo {
  phaseId: number;
  phaseIndex: number;
  phaseName: string;
  /** Lugares del cuadro generado (null = todavía no hay cuadro). */
  entrants: number | null;
  /** Los que clasifican hoy (Σ por grupo de min(clasificados, elegibles)). */
  qualifiers: number;
  adjustment: AdjustmentRound | null;
  upToDate: boolean;
  playedMatches: number;
}

export interface AdminTournamentDetail extends TournamentDetail {
  fixtureGeneratedAt: string | null;
  /** null = el formato no tiene una eliminación con "los que clasifiquen". */
  autoBracket?: AutoBracketInfo | null;
  matchCounts: { totalMatches: number; playedMatches: number; pendingMatches: number };
  allowedActions: Record<TournamentAction, boolean> & {
    transitions: { to: TournamentStatus; allowed: boolean; reason: string | null }[];
  };
  enrollments: Enrollment[];
  /** Turnos: cuántos hay, cuántos con inscritos faltan por sortear y cuántos inscritos no tienen turno. */
  shiftStatus?: { count: number; pendingShifts: number; unassigned: number };
  /** Solo en respuestas de edición: el fixture se descartó por el cambio. */
  fixtureDiscarded?: boolean;
  /** Solo al sortear un turno: más grupos que mesas. */
  tableWarning?: string | null;
}

export interface TournamentInfo {
  name: string;
  description?: string | null;
  venue?: string | null;
  venues?: TournamentVenue[] | null;
  startDate: string;
  endDate?: string | null;
}

// ─────────────── Partidas (panel) ───────────────

export type MatchLogAction = 'CARGA' | 'CORRECCION' | 'WO' | 'ANULACION' | 'PROGRAMACION' | 'ESTADO' | 'FOTO';

export interface MatchLog {
  id: number;
  action: MatchLogAction;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  note: string | null;
  createdAt: string;
  user: { id: number; email: string } | null;
}

/** GET /admin/matches/:id: la partida con las reglas que aplican y su historial. */
export interface AdminMatchDetail {
  tournament: { id: number; name: string; status: TournamentStatus };
  phase: { id: number; name: string; type: PhaseType };
  group: string | null;
  match: TournamentMatch;
  rules: {
    distance: number;
    handicap: boolean;
    inningsLimit: number | null;
    allowDraws: boolean;
    /** Contrasalida: si la blanca llega, la amarilla tiene una última entrada para igualar. */
    equalizingInning: boolean;
    bestOfSets?: number;
    setsToWin?: number;
    setTiebreakMode?: SetTiebreakMode;
    targetA: number;
    targetB: number;
    advantageA: number;
    advantageB: number;
  };
  allowedActions: { schedule: boolean; enterResults: boolean };
  logs: MatchLog[];
}

export interface RetirementPreview {
  player: string;
  affected: { matchId: number; label: string }[];
  replacements: { matchId: number; label: string; description: string }[];
}
