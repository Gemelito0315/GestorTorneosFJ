/**
 * Turnos de la fase de grupos (parte 4 del plan): numeración global de grupos y reparto de mesas.
 * Puro (sin Nest ni Prisma).
 */
import { AUTO_ENTRANTS, type TournamentConfig } from './config.types.js';

// ─────────────────────────── Numeración global ───────────────────────────

export interface ShiftNumberingInput {
  id: number;
  startsAt: Date;
  /** Grupos que tendrá el turno (0 = sin sortear). */
  groupCount: number;
  /** Tiene alguna partida EN_JUEGO o terminada a mano: sus números de grupo no pueden cambiar. */
  started: boolean;
  /** Número del primer grupo hoy (null = sin grupos). */
  currentFirst: number | null;
}

export interface GroupNumbering {
  /** Turno → número de su primer grupo (solo turnos con grupos). */
  firstNumbers: Map<number, number>;
  /** Turnos empezados cuyos grupos cambiarían de número (si hay alguno, no se puede aplicar). */
  locked: number[];
}

/** Orden cronológico de los turnos: por hora y, si coinciden, por id. */
export function compareShifts(a: { startsAt: Date; id: number }, b: { startsAt: Date; id: number }): number {
  return a.startsAt.getTime() - b.startsAt.getTime() || a.id - b.id;
}

/**
 * Grupo 1, Grupo 2… consecutivos en el orden cronológico de los turnos y, dentro de cada turno,
 * en el orden del sorteo. Un turno empezado no puede cambiar de números: si cambiaría, va en `locked`.
 */
export function planGroupNumbers(shifts: readonly ShiftNumberingInput[]): GroupNumbering {
  const firstNumbers = new Map<number, number>();
  const locked: number[] = [];
  let next = 1;
  for (const s of [...shifts].sort(compareShifts)) {
    if (s.groupCount <= 0) continue;
    firstNumbers.set(s.id, next);
    if (s.started && s.currentFirst !== next) locked.push(s.id);
    next += s.groupCount;
  }
  return { firstNumbers, locked };
}

const SHIFT_LABEL = new Intl.DateTimeFormat('es-CO', {
  timeZone: 'America/Bogota',
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  hour: 'numeric',
  minute: '2-digit',
});

/** "jueves 20 de noviembre, 2:00 p. m." (hora de Colombia, como match-format.ts del frontend). */
export function shiftLabel(startsAt: Date): string {
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    SHIFT_LABEL.formatToParts(startsAt).find((p) => p.type === type)?.value ?? '';
  const time = `${part('hour')}:${part('minute')} ${part('dayPeriod')}`.replace(/ | /g, ' ').trim();
  return `${part('weekday')} ${part('day')} de ${part('month')}, ${time}`;
}

// ─────────────────────────── Mesas ───────────────────────────

export interface ShiftTable {
  venueName: string | null;
  tableNumber: number;
}

export interface GroupTable extends ShiftTable {
  /** 1 = primer grupo de esa mesa, 2 = juega después del primero… */
  turn: number;
}

export interface TableAssignment {
  tables: (GroupTable | null)[];
  /** "10 grupos y 8 mesas: 2 grupos comparten mesa…" (null si alcanzan las mesas). */
  warning: string | null;
}

/**
 * Una mesa por grupo, en orden. Si hay más grupos que mesas, se reparte de forma equilibrada:
 * el grupo 9 de 8 mesas va a la mesa 1 después del grupo 1, el 10 a la mesa 2… (ninguna mesa
 * tiene dos grupos más que otra). Sin mesas, los grupos quedan sin mesa.
 */
export function assignTables(groupCount: number, tables: readonly ShiftTable[]): TableAssignment {
  if (!tables.length) return { tables: Array.from({ length: groupCount }, () => null), warning: null };
  const assigned = Array.from({ length: groupCount }, (_, i) => ({
    ...tables[i % tables.length],
    turn: Math.floor(i / tables.length) + 1,
  }));
  return { tables: assigned, warning: tableWarning(groupCount, tables.length) };
}

/** Aviso cuando hay más grupos que mesas (lo usan el sorteo y la vista del turno). */
export function tableWarning(groupCount: number, tableCount: number): string | null {
  if (!tableCount || groupCount <= tableCount) return null;
  const extra = groupCount - tableCount;
  return (
    `${groupCount} grupos y ${tableCount} ${tableCount === 1 ? 'mesa' : 'mesas'}: ` +
    `${extra} ${extra === 1 ? 'grupo comparte mesa y juega' : 'grupos comparten mesa y juegan'} después del otro grupo de esa mesa.`
  );
}

// ─────────────────────────── Formato ───────────────────────────

/**
 * Los turnos sortean la PRIMERA fase, que debe ser de grupos por "jugadores por grupo" (la cantidad
 * de grupos depende de cuántos juegan cada turno). Si sigue una eliminación, debe ser con "los que
 * clasifiquen" (por ranking): su cuadro se arma con "Generar cuadro" cuando todos los turnos jugaron.
 */
export function shiftFormatProblem(config: TournamentConfig): string | null {
  const [first, next, ...rest] = config.phases;
  if (first?.type !== 'GRUPOS') return 'Los turnos son para torneos que empiezan con una fase de grupos.';
  if (first.groups.mode !== 'PLAYERS_PER_GROUP') {
    return 'Con turnos, los grupos se arman por "jugadores por grupo" (la cantidad de grupos sale de cada turno).';
  }
  if (next && (next.type !== 'ELIMINACION' || next.entrants !== AUTO_ENTRANTS || next.pairing !== 'RANKED')) {
    return 'Con turnos, la fase siguiente debe ser una eliminación con "los que clasifiquen".';
  }
  if (rest.length) return 'Con turnos, el formato puede tener como mucho una fase de grupos y una eliminación.';
  return null;
}

/** Mesas de un turno en orden (sede por sede, como se configuraron). */
export function shiftTables(
  tables: readonly { venueId: string; tables: readonly number[] }[],
  venues: readonly { id: string; name: string }[],
): ShiftTable[] {
  return tables.flatMap((t) => {
    const venueName = venues.find((v) => v.id === t.venueId)?.name ?? null;
    return [...t.tables].sort((a, b) => a - b).map((tableNumber) => ({ venueName, tableNumber }));
  });
}
