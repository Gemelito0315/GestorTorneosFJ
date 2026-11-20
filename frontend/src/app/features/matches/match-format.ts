import type { MatchLogAction, MatchOutcome, MatchStatus, TournamentMatch } from '../../core/api/api.types';

/**
 * Formato de partidas para mostrar (público y panel). Las fechas usan SIEMPRE la zona horaria
 * del club para que el HTML del servidor (SSR) y el del navegador coincidan.
 */
export const APP_TIME_ZONE = 'America/Bogota';

export const MATCH_STATUS_LABELS: Record<MatchStatus, string> = {
  PENDIENTE: 'Pendiente',
  EN_JUEGO: 'En juego',
  FINALIZADA: 'Finalizada',
};

export const OUTCOME_LABELS: Record<MatchOutcome, string> = {
  NORMAL: 'Normal',
  WO: 'W.O.',
  RETIRO: 'Retiro',
};

export const LOG_ACTION_LABELS: Record<MatchLogAction, string> = {
  CARGA: 'Cargó el resultado',
  CORRECCION: 'Corrigió el resultado',
  WO: 'Registró W.O.',
  ANULACION: 'Anuló el resultado',
  PROGRAMACION: 'Programó la partida',
  ESTADO: 'Cambió el estado',
  FOTO: 'Foto de planilla',
};

/** Marcador con la ventaja del hándicap aparte: "12 (+5) = 17" (o solo "12" sin ventaja). */
export function scoreText(caroms: number | null, advantage: number): string {
  if (caroms === null) return '';
  return advantage > 0 ? `${caroms} (+${advantage}) = ${caroms + advantage}` : String(caroms);
}

/** Promedio (carambolas reales ÷ entradas) con 3 decimales: "0,750". */
export function formatAverage(caroms: number | null, innings: number | null): string {
  if (caroms === null || !innings) return '–';
  return formatDecimal(caroms / innings);
}

export function formatDecimal(value: number): string {
  return value.toLocaleString('es-CO', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
}

/** Diferencia con signo: "+10", "−5" (signo menos tipográfico), "0". */
export function signedNumber(value: number): string {
  if (value > 0) return `+${value}`;
  if (value < 0) return `−${Math.abs(value)}`;
  return '0';
}

const dateTimeFormat = new Intl.DateTimeFormat('es-CO', {
  timeZone: APP_TIME_ZONE,
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  hour: 'numeric',
  minute: '2-digit',
});

/** "vie, 20 nov, 7:30 p. m." en la hora del club. */
export function formatDateTime(iso: string | null): string {
  return iso ? dateTimeFormat.format(new Date(iso)) : '';
}

const shiftFormat = new Intl.DateTimeFormat('es-CO', {
  timeZone: APP_TIME_ZONE,
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  hour: 'numeric',
  minute: '2-digit',
});

/** Título de un turno: "Jueves 20 de noviembre · 2:00 p. m." en la hora del club. */
export function formatShiftTitle(iso: string): string {
  const parts = shiftFormat.formatToParts(new Date(iso));
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? '';
  const weekday = part('weekday');
  const time = `${part('hour')}:${part('minute')} ${part('dayPeriod')}`.replace(/\u202f|\u00a0/g, ' ').trim();
  return `${weekday.charAt(0).toLocaleUpperCase('es') + weekday.slice(1)} ${part('day')} de ${part('month')} · ${time}`;
}

/** Valor para <input type="datetime-local"> en la hora del club (Colombia no tiene horario de verano: UTC−5). */
export function toLocalInput(iso: string | null): string {
  if (!iso) return '';
  const local = new Date(new Date(iso).getTime() - 5 * 3_600_000);
  return local.toISOString().slice(0, 16);
}

/** De <input type="datetime-local"> (hora del club) a ISO con zona. */
export function fromLocalInput(value: string): string | null {
  return value ? `${value}:00-05:00` : null;
}

/** Partida con resultado de juego (no W.O. ni retiro). */
export const hasPlayedResult = (m: TournamentMatch) =>
  m.status === 'FINALIZADA' && m.result.outcome === 'NORMAL' && m.result.caromsA !== null;
