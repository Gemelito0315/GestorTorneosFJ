/**
 * Validación de un resultado de partida y cálculo del ganador. Puro (sin Nest ni Prisma):
 * lo usan el servicio, los seeds y (copiado) el formulario del frontend para validar en vivo.
 *
 * HÁNDICAP (regla del dueño del proyecto, ver CLAUDE.md):
 *  - ventaja de cada jugador = (distancia más alta de los dos) − (su distancia propia);
 *  - puntaje = carambolas reales + ventaja;
 *  - gana el primero que llega a SU distancia; si se llega al límite de entradas sin que nadie
 *    llegue, gana el de mayor puntaje; puntajes iguales = empate (o desempate obligatorio);
 *  - la ventaja NUNCA cuenta para estadísticas (promedio, series, carambolas a favor/en contra).
 * Sin hándicap ambas distancias son iguales y la ventaja es 0.
 *
 * BLANCA Y CONTRASALIDA (docs/plan-torneos-grandes.md):
 *  - la blanca (`breakSide`, la define el arrime) juega primero cada entrada; la amarilla después;
 *  - si la blanca llega a su distancia en su entrada n:
 *      · con contrasalida, la amarilla juega su entrada n: si también llega es empate; si no, gana la blanca;
 *      · sin contrasalida, la partida termina ahí: la amarilla queda con n − 1 entradas;
 *  - si la amarilla llega en su entrada n, la blanca ya jugó n entradas sin llegar: gana la amarilla;
 *  - si nadie llega, los dos jugaron el límite de entradas y decide el puntaje.
 * Las entradas se guardan por jugador para que los promedios sean exactos.
 */
import { type Rules, type SetTiebreakMode, setsNeededToWin } from './config.types.js';

export type Side = 'A' | 'B';

export interface ResultInput {
  /** Quién salió con la bola blanca. */
  breakSide: Side;
  caromsA: number;
  caromsB: number;
  inningsA: number;
  inningsB: number;
  highRunA: number;
  highRunB: number;
  /** Entrada en que hizo su mayor serie (obligatoria si la serie es mayor que 0). */
  highRunInningA?: number | null;
  highRunInningB?: number | null;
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
  /** Contrasalida: la amarilla tiene una última entrada para igualar. */
  equalizingInning: boolean;
}

export type ResultField = keyof ResultInput | 'result';

export interface ResultIssue {
  field: ResultField;
  message: string;
}

export type DecidedBy = 'DISTANCIA' | 'LIMITE_ENTRADAS' | 'DESEMPATE' | 'EMPATE' | 'SETS' | 'EXTRA_SET';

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

/**
 * Reglas efectivas de una partida concreta. `equalizingInning` ya resuelto para la fase
 * (usar `hasEqualizingInning(rules, phase.type)`: las fases viejas no lo tienen guardado).
 */
export function matchContext(
  rules: Pick<Rules, 'distance' | 'handicap' | 'inningsLimit' | 'allowDraws'>,
  ownTargetA: number | null | undefined,
  ownTargetB: number | null | undefined,
  equalizingInning: boolean,
): MatchRulesContext {
  return {
    targetA: targetFor(rules, ownTargetA),
    targetB: targetFor(rules, ownTargetB),
    inningsLimit: rules.inningsLimit,
    allowDraws: rules.allowDraws,
    equalizingInning,
  };
}

/** Ventaja inicial de cada lado: distancia más alta − distancia propia. */
export function advantages(ctx: Pick<MatchRulesContext, 'targetA' | 'targetB'>): { A: number; B: number } {
  const max = Math.max(ctx.targetA, ctx.targetB);
  return { A: max - ctx.targetA, B: max - ctx.targetB };
}

export const otherSide = (s: Side): Side => (s === 'A' ? 'B' : 'A');

const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0;
const present = (v: number | null | undefined): v is number => v !== null && v !== undefined;

/**
 * Entradas que le corresponden a la amarilla según lo que hizo la blanca (para sugerirlas en el formulario).
 * La blanca llegó: con contrasalida las mismas, sin contrasalida una menos. Si no llegó: las mismas.
 */
export function expectedYellowInnings(whiteInnings: number, whiteReached: boolean, equalizingInning: boolean): number {
  return whiteReached && !equalizingInning ? Math.max(0, whiteInnings - 1) : whiteInnings;
}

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

  // ── Forma: enteros no negativos y quién salió con la blanca ──
  if (input.breakSide !== 'A' && input.breakSide !== 'B') err('breakSide', 'Indica quién salió con la bola blanca.');
  for (const f of ['caromsA', 'caromsB', 'inningsA', 'inningsB', 'highRunA', 'highRunB'] as const) {
    if (!isCount(input[f])) err(f, 'Debe ser un número entero mayor o igual a 0.');
  }
  for (const f of ['highRunInningA', 'highRunInningB'] as const) {
    if (present(input[f]) && !isCount(input[f])) err(f, 'Debe ser un número entero mayor o igual a 1.');
  }
  if (errors.length) return base;

  const { caromsA, caromsB, breakSide } = input;
  base.scoreA = caromsA + adv.A;
  base.scoreB = caromsB + adv.B;
  const white = breakSide;
  const yellow = otherSide(white);

  // ── Datos de cada jugador ──
  const sides = (['A', 'B'] as const).map((side) => ({
    side,
    caroms: side === 'A' ? caromsA : caromsB,
    innings: side === 'A' ? input.inningsA : input.inningsB,
    highRun: side === 'A' ? input.highRunA : input.highRunB,
    highRunInning: side === 'A' ? input.highRunInningA : input.highRunInningB,
    target: side === 'A' ? ctx.targetA : ctx.targetB,
  }));
  const of = (side: Side) => sides.find((s) => s.side === side)!;

  for (const s of sides) {
    if (ctx.inningsLimit !== null && s.innings > ctx.inningsLimit) {
      err(`innings${s.side}`, `El límite es de ${ctx.inningsLimit} entradas.`);
    }
    if (s.side === white && s.innings < 1) err(`innings${s.side}`, 'La blanca juega al menos 1 entrada.');
    if (s.caroms > s.target) err(`caroms${s.side}`, `No puede pasar de su distancia (${s.target}).`);
    if (s.innings === 0 && s.caroms > 0) err(`innings${s.side}`, 'Sin entradas no puede tener carambolas.');

    if (s.highRun > s.caroms) {
      err(`highRun${s.side}`, 'La mayor serie no puede superar las carambolas.');
    } else if (s.innings >= 1 && s.caroms > 0 && s.highRun < Math.ceil(s.caroms / s.innings)) {
      err(
        `highRun${s.side}`,
        `Con ${s.caroms} carambolas en ${s.innings} entradas, la mayor serie es al menos ${Math.ceil(s.caroms / s.innings)}.`,
      );
    }

    const inningField = `highRunInning${s.side}` as const;
    if (s.highRun > 0) {
      if (!present(s.highRunInning)) err(inningField, 'Indica en qué entrada hizo la mayor serie.');
      else if (s.highRunInning < 1 || s.highRunInning > s.innings) {
        err(inningField, `Debe estar entre 1 y sus entradas (${s.innings}).`);
      }
    } else if (present(s.highRunInning)) {
      err(inningField, 'Sin serie no hay entrada de la mayor serie.');
    }
  }
  if (errors.length) return base;

  // ── ¿Cómo terminó? (la blanca juega primero cada entrada) ──
  const w = of(white);
  const y = of(yellow);
  const reachedW = w.caroms === w.target;
  const reachedY = y.caroms === y.target;
  const yellowLabel = `la amarilla (${yellow === 'A' ? 'jugador A' : 'jugador B'})`;

  let winner: Side | null = null;
  let decidedBy: DecidedBy;

  if (reachedW && reachedY) {
    if (!ctx.equalizingInning) {
      err(`caroms${yellow}`, 'Sin contrasalida la partida termina cuando la blanca llega: la amarilla no puede llegar a su distancia.');
      return base;
    }
    if (y.innings !== w.innings) {
      err(`innings${yellow}`, `Si iguala en la contrasalida, ${yellowLabel} juega las mismas ${w.innings} entradas que la blanca.`);
      return base;
    }
    decidedBy = 'EMPATE'; // igualó en la contrasalida
  } else if (reachedW) {
    const expected = expectedYellowInnings(w.innings, true, ctx.equalizingInning);
    if (y.innings !== expected) {
      err(
        `innings${yellow}`,
        ctx.equalizingInning
          ? `Con contrasalida, ${yellowLabel} juega las mismas ${w.innings} entradas que la blanca.`
          : `Sin contrasalida, ${yellowLabel} termina con una entrada menos que la blanca (${expected}).`,
      );
      return base;
    }
    winner = white;
    decidedBy = 'DISTANCIA';
  } else if (reachedY) {
    if (w.innings !== y.innings) {
      err(`innings${white}`, `La amarilla llegó en su entrada ${y.innings}: la blanca jugó las mismas ${y.innings} entradas.`);
      return base;
    }
    winner = yellow;
    decidedBy = 'DISTANCIA';
  } else {
    if (w.innings !== y.innings) {
      err(`innings${yellow}`, 'Si nadie llegó a su distancia, los dos juegan las mismas entradas.');
      return base;
    }
    if (ctx.inningsLimit === null || w.innings !== ctx.inningsLimit) {
      err(
        'result',
        ctx.inningsLimit !== null
          ? `La partida aún no termina: nadie llegó a su distancia y no se llegó al límite de ${ctx.inningsLimit} entradas. Si no se va a jugar, regístrala como W.O.`
          : 'La partida aún no termina: nadie llegó a su distancia. Si no se va a jugar, regístrala como W.O.',
      );
      return base;
    }
    if (base.scoreA !== base.scoreB) {
      winner = base.scoreA > base.scoreB ? 'A' : 'B';
      decidedBy = 'LIMITE_ENTRADAS';
    } else {
      decidedBy = 'EMPATE';
    }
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

// ─────────────────────────── Partidas por sets ───────────────────────────

export type SetTiebreakAction = 'EXTRA_SET' | 'PENALTIES' | 'DRAW';

export interface SetInput extends ResultInput {
  setNumber: number;
}

export interface SetMatchInput {
  sets: SetInput[];
  /** Cómo resolver un empate al completar los sets reglamentarios (cuando la serie quedó igualada). */
  setTiebreakAction?: SetTiebreakAction | null;
  /** Tiros de desempate ("penaltis") de la serie cuando setTiebreakAction === 'PENALTIES'. */
  tiebreakA?: number | null;
  tiebreakB?: number | null;
  /** true al guardar sets parciales mientras la partida sigue EN_JUEGO. */
  allowPartial?: boolean;
}

export interface SetMatchRulesContext extends MatchRulesContext {
  bestOfSets: number;
  setTiebreakMode: SetTiebreakMode;
}

export interface SetEvaluationItem {
  setNumber: number;
  evaluation: ResultEvaluation;
}

export interface SetMatchIssue {
  field: string;
  message: string;
}

export interface SetMatchEvaluation {
  valid: boolean;
  /** true = el enfrentamiento terminó (un jugador alcanzó setsToWin, o se resolvió/empató al final). */
  complete: boolean;
  /** true = los sets reglamentarios terminaron empatados y falta decidir/completar el desempate. */
  needsTieResolution: boolean;
  errors: SetMatchIssue[];
  sets: SetEvaluationItem[];
  setsA: number;
  setsB: number;
  caromsA: number;
  caromsB: number;
  inningsA: number;
  inningsB: number;
  highRunA: number;
  highRunB: number;
  highRunInningA: number | null;
  highRunInningB: number | null;
  winnerSide: Side | null;
  decidedBy: DecidedBy | null;
  resolvedTiebreakAction: SetTiebreakAction | null;
  advantageA: number;
  advantageB: number;
}

export function setMatchContext(
  rules: Pick<Rules, 'distance' | 'handicap' | 'inningsLimit' | 'allowDraws' | 'bestOfSets' | 'setTiebreakMode'>,
  ownTargetA: number | null | undefined,
  ownTargetB: number | null | undefined,
  equalizingInning: boolean,
): SetMatchRulesContext {
  return {
    ...matchContext(rules, ownTargetA, ownTargetB, equalizingInning),
    bestOfSets: rules.bestOfSets && rules.bestOfSets > 1 ? rules.bestOfSets : 1,
    setTiebreakMode: rules.setTiebreakMode ?? 'CHOICE',
  };
}

/**
 * Valida una partida jugada por sets (ej. 2 de 3, 3 de 5). Reutiliza `evaluateResult()` en cada set
 * (blanca, amarilla, contrasalida, límite de entradas, mayor serie y hándicap).
 */
export function evaluateSetMatch(input: SetMatchInput, ctx: SetMatchRulesContext): SetMatchEvaluation {
  const errors: SetMatchIssue[] = [];
  const err = (field: string, message: string) => errors.push({ field, message });
  const adv = advantages(ctx);
  const needed = setsNeededToWin(ctx.bestOfSets);

  const empty: SetMatchEvaluation = {
    valid: false,
    complete: false,
    needsTieResolution: false,
    errors,
    sets: [],
    setsA: 0,
    setsB: 0,
    caromsA: 0,
    caromsB: 0,
    inningsA: 0,
    inningsB: 0,
    highRunA: 0,
    highRunB: 0,
    highRunInningA: null,
    highRunInningB: null,
    winnerSide: null,
    decidedBy: null,
    resolvedTiebreakAction: null,
    advantageA: adv.A,
    advantageB: adv.B,
  };

  if (!Array.isArray(input.sets) || input.sets.length === 0) {
    err('sets', 'Registra al menos el resultado de un set.');
    return empty;
  }

  let setsA = 0;
  let setsB = 0;
  let caromsA = 0;
  let caromsB = 0;
  let inningsA = 0;
  let inningsB = 0;
  let highRunA = 0;
  let highRunB = 0;
  let highRunInningA: number | null = null;
  let highRunInningB: number | null = null;
  const evaluatedSets: SetEvaluationItem[] = [];

  for (let i = 0; i < input.sets.length; i++) {
    const s = input.sets[i];
    const expectedNum = i + 1;
    if (s.setNumber !== expectedNum) {
      err(`sets[${i}].setNumber`, `El set #${i + 1} debe tener número ${expectedNum}.`);
    }

    const isExtraSet = expectedNum > ctx.bestOfSets;
    if (!isExtraSet && (setsA >= needed || setsB >= needed)) {
      err(`sets[${i}]`, `La serie ya terminó (${setsA}-${setsB}): no se pueden cargar más sets.`);
      break;
    }
    if (isExtraSet) {
      if (ctx.setTiebreakMode === 'PENALTIES' || ctx.setTiebreakMode === 'DRAW') {
        err(`sets[${i}]`, 'Esta fase no permite jugar un set extra de desempate.');
        break;
      }
      if (setsA !== setsB) {
        err(`sets[${i}]`, `El desempate por set extra ya terminó (${setsA}-${setsB}): no puede haber más sets.`);
        break;
      }
    }

    const hasSetTiebreak = present(s.tiebreakA) || present(s.tiebreakB);
    const canSetUsePenalties = ctx.setTiebreakMode === 'PENALTIES' || ctx.setTiebreakMode === 'CHOICE';
    if (hasSetTiebreak && !canSetUsePenalties) {
      err(`sets[${i}].tiebreakA`, 'Esta fase no usa tiros de salida para desempatar sets.');
    }

    // Si el set trae tiros de desempate propios, los validamos con allowDraws = false; si no, puede quedar empatado.
    const setEval = evaluateResult(s, {
      targetA: ctx.targetA,
      targetB: ctx.targetB,
      inningsLimit: ctx.inningsLimit,
      equalizingInning: ctx.equalizingInning,
      allowDraws: !hasSetTiebreak,
    });

    if (!setEval.valid) {
      for (const e of setEval.errors) {
        err(`sets[${i}].${e.field}`, `Set ${expectedNum}: ${e.message}`);
      }
    }

    evaluatedSets.push({ setNumber: expectedNum, evaluation: setEval });
    if (setEval.winnerSide === 'A') setsA++;
    else if (setEval.winnerSide === 'B') setsB++;

    if (isCount(s.caromsA) && isCount(s.caromsB) && isCount(s.inningsA) && isCount(s.inningsB)) {
      caromsA += s.caromsA;
      caromsB += s.caromsB;
      inningsA += s.inningsA;
      inningsB += s.inningsB;
      if (isCount(s.highRunA) && s.highRunA > highRunA) {
        highRunA = s.highRunA;
        highRunInningA = s.highRunInningA ?? null;
      }
      if (isCount(s.highRunB) && s.highRunB > highRunB) {
        highRunB = s.highRunB;
        highRunInningB = s.highRunInningB ?? null;
      }
    }
  }

  if (errors.length) {
    return {
      ...empty,
      sets: evaluatedSets,
      setsA,
      setsB,
      caromsA,
      caromsB,
      inningsA,
      inningsB,
      highRunA,
      highRunB,
      highRunInningA,
      highRunInningB,
    };
  }

  const baseResult: SetMatchEvaluation = {
    ...empty,
    valid: true,
    sets: evaluatedSets,
    setsA,
    setsB,
    caromsA,
    caromsB,
    inningsA,
    inningsB,
    highRunA,
    highRunB,
    highRunInningA,
    highRunInningB,
  };

  const hasMatchTiebreak = present(input.tiebreakA) || present(input.tiebreakB);
  const count = input.sets.length;

  // 1) Ganador antes o al cumplir los sets reglamentarios
  if (count <= ctx.bestOfSets && (setsA >= needed || setsB >= needed)) {
    if (hasMatchTiebreak) {
      err('tiebreakA', 'Ya hay un ganador por sets: no cargues tiros de desempate.');
      return { ...baseResult, valid: false };
    }
    return {
      ...baseResult,
      complete: true,
      winnerSide: setsA >= needed ? 'A' : 'B',
      decidedBy: 'SETS',
    };
  }

  // 2) Se jugó un set extra y rompió el empate
  if (count > ctx.bestOfSets && setsA !== setsB) {
    if (hasMatchTiebreak) {
      err('tiebreakA', 'El set extra ya definió al ganador: no cargues tiros de desempate.');
      return { ...baseResult, valid: false };
    }
    return {
      ...baseResult,
      complete: true,
      winnerSide: setsA > setsB ? 'A' : 'B',
      decidedBy: 'EXTRA_SET',
      resolvedTiebreakAction: 'EXTRA_SET',
    };
  }

  // 3) Faltan sets reglamentarios todavía
  if (count < ctx.bestOfSets) {
    if (hasMatchTiebreak) {
      err('tiebreakA', 'Aún faltan sets reglamentarios por jugar.');
      return { ...baseResult, valid: false };
    }
    if (input.allowPartial) {
      return { ...baseResult, complete: false };
    }
    err('sets', `La partida aún no termina: lleva ${setsA}-${setsB} y se juega al mejor de ${ctx.bestOfSets} sets.`);
    return { ...baseResult, valid: false };
  }

  // 4) Se jugaron todos los sets reglamentarios (y posibles extras): ¿hay desempate natural o empate?
  if (setsA !== setsB) {
    if (hasMatchTiebreak) {
      err('tiebreakA', 'Ya hay un ganador por sets: no cargues tiros de desempate.');
      return { ...baseResult, valid: false };
    }
    return {
      ...baseResult,
      complete: true,
      winnerSide: setsA > setsB ? 'A' : 'B',
      decidedBy: 'SETS',
    };
  }

  // 5) Serie empatada en sets (ej. 1-1 o 0-0 tras completar los sets)
  const effectiveAction: SetTiebreakAction | null =
    ctx.setTiebreakMode === 'CHOICE' ? (input.setTiebreakAction ?? null) : ctx.setTiebreakMode;

  if (ctx.setTiebreakMode !== 'CHOICE' && input.setTiebreakAction && input.setTiebreakAction !== ctx.setTiebreakMode) {
    err('setTiebreakAction', `Esta fase exige resolver el empate mediante: ${ctx.setTiebreakMode}.`);
    return { ...baseResult, valid: false };
  }

  if (effectiveAction === 'DRAW' && !ctx.allowDraws) {
    err('setTiebreakAction', 'Esta fase no permite empate: elige jugar un set más o definir por tiros de salida.');
    return { ...baseResult, valid: false };
  }

  if (!effectiveAction) {
    if (input.allowPartial) {
      return { ...baseResult, complete: false, needsTieResolution: true };
    }
    err('setTiebreakAction', 'La serie quedó empatada: elige jugar un set más, definir por tiros de salida ("penaltis") o dejar empate.');
    return { ...baseResult, valid: false, needsTieResolution: true };
  }

  if (effectiveAction === 'EXTRA_SET') {
    if (hasMatchTiebreak) {
      err('tiebreakA', 'Elegiste definir con un set extra, no con tiros de desempate.');
      return { ...baseResult, valid: false, needsTieResolution: true };
    }
    if (input.allowPartial) {
      return { ...baseResult, complete: false, needsTieResolution: true, resolvedTiebreakAction: 'EXTRA_SET' };
    }
    err('sets', `La serie quedó empatada (${setsA}-${setsB}): registra el set extra #${count + 1} para definir al ganador.`);
    return { ...baseResult, valid: false, needsTieResolution: true };
  }

  if (effectiveAction === 'DRAW') {
    if (hasMatchTiebreak) {
      err('tiebreakA', 'Si dejas la partida empatada no debes cargar tiros de desempate.');
      return { ...baseResult, valid: false };
    }
    return {
      ...baseResult,
      complete: true,
      winnerSide: null,
      decidedBy: 'EMPATE',
      resolvedTiebreakAction: 'DRAW',
    };
  }

  // effectiveAction === 'PENALTIES'
  if (!present(input.tiebreakA)) err('tiebreakA', 'Carga los tiros de salida ("penaltis") del jugador A.');
  if (!present(input.tiebreakB)) err('tiebreakB', 'Carga los tiros de salida ("penaltis") del jugador B.');
  if (present(input.tiebreakA) && !isCount(input.tiebreakA)) err('tiebreakA', 'Debe ser un número entero mayor o igual a 0.');
  if (present(input.tiebreakB) && !isCount(input.tiebreakB)) err('tiebreakB', 'Debe ser un número entero mayor o igual a 0.');
  if (errors.length) {
    return { ...baseResult, valid: false, needsTieResolution: true };
  }
  if (input.tiebreakA === input.tiebreakB) {
    err('tiebreakB', 'Los tiros de salida ("penaltis") no pueden terminar igualados.');
    return { ...baseResult, valid: false, needsTieResolution: true };
  }

  return {
    ...baseResult,
    complete: true,
    winnerSide: input.tiebreakA! > input.tiebreakB! ? 'A' : 'B',
    decidedBy: 'DESEMPATE',
    resolvedTiebreakAction: 'PENALTIES',
  };
}
