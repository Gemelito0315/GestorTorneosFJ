/**
 * Qué se puede hacer en cada estado del torneo. Fuente única de verdad:
 * el servicio la consulta antes de cada acción y el README la documenta.
 */

export const TOURNAMENT_STATUSES = ['BORRADOR', 'PROGRAMADO', 'EN_CURSO', 'FINALIZADO'] as const;
export type TournamentStatus = (typeof TOURNAMENT_STATUSES)[number];

export type TournamentAction =
  | 'editInfo' // nombre, fechas, sede, descripción
  | 'editConfig' // formato
  | 'enroll' // inscribir / retirar / siembra / hándicap
  | 'enrollInShift' // lo mismo en un torneo con turnos (solo en turnos sin sortear; no descarta el fixture)
  | 'manageShifts' // crear, editar y eliminar turnos (SUPER_ADMIN)
  | 'drawShift' // sortear (o volver a sortear) los grupos de un turno
  | 'generateFixture' // generar o regenerar
  | 'discardFixture'
  | 'generateBracket' // rehacer el cuadro de una eliminación con "los que clasifiquen" (sin partidas de eliminación jugadas)
  | 'moveGroupPlayers'
  | 'delete'
  | 'scheduleMatches' // fecha/hora y mesa de cada partida
  | 'enterResults' // en juego, cargar/corregir/anular resultados, W.O., desempates manuales
  | 'retirePlayers' // retiro de un jugador con el torneo en curso
  | 'editCategoryDistances' // hándicap: tabla de distancias por categoría (SUPER_ADMIN), hasta la primera partida jugada
  | 'changeCategory' // hándicap: categoría de un inscrito (el servicio revisa que ese jugador no haya jugado)
  | 'checkIn'; // check-in del día: presente / ausente, cerrar y reabrir (el servicio revisa que el jugador no haya jugado)

const ALLOWED: Record<TournamentAction, readonly TournamentStatus[]> = {
  editInfo: ['BORRADOR', 'PROGRAMADO', 'EN_CURSO'],
  editConfig: ['BORRADOR'],
  enroll: ['BORRADOR'],
  enrollInShift: ['BORRADOR', 'PROGRAMADO', 'EN_CURSO'],
  manageShifts: ['BORRADOR', 'PROGRAMADO', 'EN_CURSO'],
  drawShift: ['BORRADOR', 'PROGRAMADO', 'EN_CURSO'],
  generateFixture: ['BORRADOR', 'PROGRAMADO'],
  discardFixture: ['BORRADOR'],
  generateBracket: ['BORRADOR', 'PROGRAMADO', 'EN_CURSO'],
  moveGroupPlayers: ['BORRADOR', 'PROGRAMADO'],
  delete: ['BORRADOR', 'PROGRAMADO', 'EN_CURSO', 'FINALIZADO'],
  scheduleMatches: ['PROGRAMADO', 'EN_CURSO'],
  enterResults: ['EN_CURSO'],
  retirePlayers: ['EN_CURSO'],
  editCategoryDistances: ['BORRADOR', 'PROGRAMADO', 'EN_CURSO'],
  changeCategory: ['BORRADOR', 'PROGRAMADO', 'EN_CURSO'],
  checkIn: ['PROGRAMADO', 'EN_CURSO'],
};

/** Acciones que además exigen que no se haya jugado ninguna partida. */
const REQUIRES_NO_PLAYED_MATCHES: readonly TournamentAction[] = [
  'generateFixture', 'moveGroupPlayers', 'generateBracket', 'editCategoryDistances',
];

/** Mensajes propios cuando la acción se bloquea por partidas jugadas. */
const PLAYED_MESSAGE: Partial<Record<TournamentAction, string>> = {
  editCategoryDistances:
    'La tabla de distancias quedó bloqueada: ya se jugó (o está en juego) la primera partida del torneo. ' +
    'Así todos los de una misma categoría juegan a la misma distancia.',
};

/**
 * Qué partidas cuentan como "jugadas" para cada acción (lo que el servicio pasa en `playedMatches`).
 * generateBracket: solo las de la eliminación; las de grupos no impiden rehacer el cuadro.
 */
const PLAYED_SCOPE: Partial<Record<TournamentAction, string>> = { generateBracket: ' de eliminación' };

export const STATUS_LABEL: Record<TournamentStatus, string> = {
  BORRADOR: 'en BORRADOR',
  PROGRAMADO: 'PROGRAMADO',
  EN_CURSO: 'EN CURSO',
  FINALIZADO: 'FINALIZADO',
};

const ACTION_LABEL: Record<TournamentAction, string> = {
  editInfo: 'editar los datos generales',
  editConfig: 'cambiar el formato',
  enroll: 'cambiar las inscripciones',
  enrollInShift: 'cambiar las inscripciones',
  manageShifts: 'cambiar los horarios de grupos',
  drawShift: 'sortear los grupos de un turno',
  generateFixture: 'generar el fixture',
  discardFixture: 'descartar el fixture',
  generateBracket: 'generar el cuadro',
  moveGroupPlayers: 'mover jugadores entre grupos',
  delete: 'eliminar el torneo',
  scheduleMatches: 'programar partidas',
  enterResults: 'cargar resultados',
  retirePlayers: 'retirar jugadores',
  editCategoryDistances: 'cambiar la tabla de distancias',
  changeCategory: 'cambiar la categoría de un inscrito',
  checkIn: 'hacer el check-in',
};

export class PolicyViolation extends Error {
  constructor(
    readonly code: 'INVALID_STATE' | 'PENDING_MATCHES' | 'FIXTURE_REQUIRED' | 'MATCHES_PLAYED',
    message: string,
  ) {
    super(message);
  }
}

export interface PolicyContext {
  /** Partidas EN_JUEGO o FINALIZADA. */
  playedMatches?: number;
}

/** Devuelve el motivo si la acción no está permitida, o null si se puede. */
export function checkAction(
  action: TournamentAction,
  status: TournamentStatus,
  ctx: PolicyContext = {},
): PolicyViolation | null {
  if (!ALLOWED[action].includes(status)) {
    const allowedIn = ALLOWED[action].map((s) => STATUS_LABEL[s]).join(' o ');
    return new PolicyViolation(
      'INVALID_STATE',
      `No se puede ${ACTION_LABEL[action]} con el torneo ${STATUS_LABEL[status]} (solo ${allowedIn}).`,
    );
  }
  if (REQUIRES_NO_PLAYED_MATCHES.includes(action) && (ctx.playedMatches ?? 0) > 0) {
    return new PolicyViolation(
      'MATCHES_PLAYED',
      PLAYED_MESSAGE[action] ??
      `No se puede ${ACTION_LABEL[action]}: ya hay ${ctx.playedMatches} partida(s)${PLAYED_SCOPE[action] ?? ''} jugada(s) o en juego.`,
    );
  }
  return null;
}

export interface TransitionContext {
  hasFixture: boolean;
  playedMatches: number;
  /** Partidas que no están FINALIZADA (incluye las "por definir"). */
  pendingMatches: number;
}

/** Cambios de estado permitidos y sus condiciones. */
export const TRANSITIONS: Record<TournamentStatus, readonly TournamentStatus[]> = {
  BORRADOR: ['PROGRAMADO'],
  PROGRAMADO: ['BORRADOR', 'EN_CURSO'],
  EN_CURSO: ['PROGRAMADO', 'FINALIZADO'],
  FINALIZADO: ['EN_CURSO'],
};

export function checkTransition(
  from: TournamentStatus,
  to: TournamentStatus,
  ctx: TransitionContext,
): PolicyViolation | null {
  if (from === to) {
    return new PolicyViolation('INVALID_STATE', `El torneo ya está ${STATUS_LABEL[to]}.`);
  }
  if (!TRANSITIONS[from].includes(to)) {
    const options = TRANSITIONS[from].map((s) => STATUS_LABEL[s]).join(' o ');
    return new PolicyViolation(
      'INVALID_STATE',
      `Un torneo ${STATUS_LABEL[from]} no puede pasar a ${STATUS_LABEL[to]} (solo a ${options}).`,
    );
  }
  if (from === 'BORRADOR' && to === 'PROGRAMADO' && !ctx.hasFixture) {
    return new PolicyViolation('FIXTURE_REQUIRED', 'Para publicar el torneo primero genera el fixture.');
  }
  if ((to === 'BORRADOR' || (from === 'EN_CURSO' && to === 'PROGRAMADO')) && ctx.playedMatches > 0) {
    return new PolicyViolation(
      'MATCHES_PLAYED',
      `No se puede volver a ${STATUS_LABEL[to]}: ya hay ${ctx.playedMatches} partida(s) jugada(s) o en juego.`,
    );
  }
  if (to === 'FINALIZADO' && ctx.pendingMatches > 0) {
    return new PolicyViolation(
      'PENDING_MATCHES',
      `No se puede finalizar: faltan ${ctx.pendingMatches} ${ctx.pendingMatches === 1 ? 'partida' : 'partidas'} por terminar.`,
    );
  }
  return null;
}
