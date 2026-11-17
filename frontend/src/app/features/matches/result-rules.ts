/**
 * COPIA de backend/src/tournaments/engine/match-result.ts para validar en vivo en el formulario
 * de carga (el backend sigue siendo la autoridad). Si cambias las reglas, cambia los dos archivos
 * y sus tests (los casos son los mismos).
 *
 * HÁNDICAP (regla del dueño del proyecto, ver CLAUDE.md):
 *  - ventaja de cada jugador = (distancia más alta de los dos) − (su distancia propia);
 *  - puntaje = carambolas reales + ventaja;
 *  - gana el primero que llega a SU distancia; si se llega al límite de entradas sin que nadie
 *    llegue, gana el de mayor puntaje; puntajes iguales = empate (o desempate obligatorio);
 *  - la ventaja NUNCA cuenta para estadísticas (promedio, series, carambolas a favor/en contra).
 * Sin hándicap ambas distancias son iguales y la ventaja es 0.
 */
import type { Rules } from '../../core/api/api.types';

export type Side = 'A' | 'B';

export interface ResultInput {
  caromsA: number;
  caromsB: number;
  innings: number;
  highRunA: number;
  highRunB: number;
  tiebreakA?: number | null;
  tiebreakB?: number | null;
}

/** Lo que hace falta de las reglas de la fase y de los jugadores para evaluar una partida. */
export interface MatchRulesContext {
  /** Distancia de cada jugador (con hándicap: la propia; sin hándicap: la de la fase). */
  targetA: number;
  targetB: number;
  inningsLimit: number | null;
  allowDraws: boolean;
}

export type ResultField = keyof ResultInput | 'result';

export interface ResultIssue {
  field: ResultField;
  message: string;
}

export type DecidedBy = 'DISTANCIA' | 'LIMITE_ENTRADAS' | 'DESEMPATE' | 'EMPATE';

export interface ResultEvaluation {
  valid: boolean;
  errors: ResultIssue[];
  /** null = empate (o resultado inválido). */
  winnerSide: Side | null;
  decidedBy: DecidedBy | null;
  /** Ventaja inicial de cada jugador (0 sin hándicap). */
  advantageA: number;
  advantageB: number;
  /** Puntaje = carambolas reales + ventaja. */
  scoreA: number;
  scoreB: number;
  /** true = terminaron igualados y la fase exige desempate. */
  needsTiebreak: boolean;
}

/** Distancia de un jugador en una fase: la propia si la fase usa hándicap, si no la de la fase. */
export function targetFor(rules: Pick<Rules, 'distance' | 'handicap'>, ownTarget: number | null | undefined): number {
  return rules.handicap && ownTarget ? ownTarget : rules.distance;
}

/** Reglas efectivas de una partida concreta. */
export function matchContext(
  rules: Pick<Rules, 'distance' | 'handicap' | 'inningsLimit' | 'allowDraws'>,
  ownTargetA: number | null | undefined,
  ownTargetB: number | null | undefined,
): MatchRulesContext {
  return {
    targetA: targetFor(rules, ownTargetA),
    targetB: targetFor(rules, ownTargetB),
    inningsLimit: rules.inningsLimit,
    allowDraws: rules.allowDraws,
  };
}

/** Ventaja inicial de cada lado: distancia más alta − distancia propia. */
export function advantages(ctx: Pick<MatchRulesContext, 'targetA' | 'targetB'>): { A: number; B: number } {
  const max = Math.max(ctx.targetA, ctx.targetB);
  return { A: max - ctx.targetA, B: max - ctx.targetB };
}

const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0;
const present = (v: number | null | undefined): v is number => v !== null && v !== undefined;

export function evaluateResult(input: ResultInput, ctx: MatchRulesContext): ResultEvaluation {
  const errors: ResultIssue[] = [];
  const err = (field: ResultField, message: string) => errors.push({ field, message });
  const adv = advantages(ctx);
  const base: ResultEvaluation = {
    valid: false,
    errors,
    winnerSide: null,
    decidedBy: null,
    advantageA: adv.A,
    advantageB: adv.B,
    scoreA: 0,
    scoreB: 0,
    needsTiebreak: false,
  };

  // ── Forma: enteros no negativos ──
  for (const f of ['caromsA', 'caromsB', 'innings', 'highRunA', 'highRunB'] as const) {
    if (!isCount(input[f])) err(f, 'Debe ser un número entero mayor o igual a 0.');
  }
  if (errors.length) return base;
  const { caromsA, caromsB, innings, highRunA, highRunB } = input;
  base.scoreA = caromsA + adv.A;
  base.scoreB = caromsB + adv.B;

  if (innings < 1) err('innings', 'Debe haber al menos 1 entrada.');
  if (ctx.inningsLimit !== null && innings > ctx.inningsLimit) {
    err('innings', `El límite es de ${ctx.inningsLimit} entradas.`);
  }

  // ── Carambolas y series de cada jugador ──
  const sides = [
    { side: 'A' as const, caroms: caromsA, highRun: highRunA, target: ctx.targetA },
    { side: 'B' as const, caroms: caromsB, highRun: highRunB, target: ctx.targetB },
  ];
  for (const s of sides) {
    if (s.caroms > s.target) err(`caroms${s.side}`, `No puede pasar de su distancia (${s.target}).`);
    if (s.highRun > s.caroms) {
      err(`highRun${s.side}`, 'La mayor serie no puede superar las carambolas.');
    } else if (innings >= 1 && s.caroms > 0 && s.highRun < Math.ceil(s.caroms / innings)) {
      err(
        `highRun${s.side}`,
        `Con ${s.caroms} carambolas en ${innings} entradas, la mayor serie es al menos ${Math.ceil(s.caroms / innings)}.`,
      );
    }
  }
  if (errors.length) return base;

  // ── ¿Terminó la partida? ──
  const reachedA = caromsA === ctx.targetA;
  const reachedB = caromsB === ctx.targetB;
  const atLimit = ctx.inningsLimit !== null && innings === ctx.inningsLimit;
  if (!reachedA && !reachedB && !atLimit) {
    err(
      'result',
      ctx.inningsLimit !== null
        ? `La partida aún no termina: nadie llegó a su distancia y no se llegó al límite de ${ctx.inningsLimit} entradas. Si no se va a jugar, regístrala como W.O.`
        : 'La partida aún no termina: nadie llegó a su distancia. Si no se va a jugar, regístrala como W.O.',
    );
    return base;
  }

  // ── Ganador ──
  let winner: Side | null = null;
  let decidedBy: DecidedBy;
  if (reachedA !== reachedB) {
    winner = reachedA ? 'A' : 'B';
    decidedBy = 'DISTANCIA';
  } else if (reachedA && reachedB) {
    decidedBy = 'EMPATE'; // los dos llegaron (entrada de igualación)
  } else if (base.scoreA !== base.scoreB) {
    winner = base.scoreA > base.scoreB ? 'A' : 'B';
    decidedBy = 'LIMITE_ENTRADAS';
  } else {
    decidedBy = 'EMPATE';
  }

  // ── Empate y desempate ──
  const hasTiebreak = present(input.tiebreakA) || present(input.tiebreakB);
  if (winner === null && !ctx.allowDraws) {
    base.needsTiebreak = true;
    if (!present(input.tiebreakA)) err('tiebreakA', 'Terminaron igualados: carga los tiros de desempate.');
    if (!present(input.tiebreakB)) err('tiebreakB', 'Terminaron igualados: carga los tiros de desempate.');
    if (present(input.tiebreakA) && !isCount(input.tiebreakA)) err('tiebreakA', 'Debe ser un número entero mayor o igual a 0.');
    if (present(input.tiebreakB) && !isCount(input.tiebreakB)) err('tiebreakB', 'Debe ser un número entero mayor o igual a 0.');
    if (errors.length) return base;
    if (input.tiebreakA === input.tiebreakB) {
      err('tiebreakB', 'El desempate no puede terminar igualado.');
      return base;
    }
    winner = input.tiebreakA! > input.tiebreakB! ? 'A' : 'B';
    decidedBy = 'DESEMPATE';
  } else if (hasTiebreak) {
    err(
      'tiebreakA',
      winner === null ? 'En esta fase se permite el empate: no se cargan tiros de desempate.' : 'Solo se carga desempate si terminan igualados.',
    );
    return base;
  }

  return { ...base, valid: true, winnerSide: winner, decidedBy };
}
