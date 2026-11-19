/**
 * Resultados DE DEMOSTRACIÓN para "Copa Demo – Grupos + Eliminación" (desarrollo):
 *  - programa fecha/hora y mesa de todas las partidas de grupos y de los cuartos;
 *  - carga los 24 partidos de grupos (con un empate, una partida al límite de entradas y un W.O.);
 *  - los cuartos se completan solos y se cargan los 4 (uno con desempate);
 *  - deja la primera semifinal EN JUEGO en la mesa 1.
 * Usa las MISMAS operaciones que la API (validación, avance del cuadro, auditoría).
 * Idempotente: solo carga las partidas que sigan pendientes.
 * Requiere: npm run db:seed:tournaments.   Ejecutar con:  npm run db:seed:results   ⚠️ No usar en producción.
 */
import { config as loadEnv } from 'dotenv';
import { PrismaPg } from '@prisma/adapter-pg';
import { type Prisma, PrismaClient } from '../src/generated/prisma/client.js';
import {
  MatchOpError,
  recordWalkover,
  saveResult,
  scheduleMatch,
  setMatchStatus,
} from '../src/matches/match-operations.js';
import type { PhaseSettings } from '../src/tournaments/engine/build-fixture.js';
import { hasEqualizingInning } from '../src/tournaments/engine/config.types.js';
import { type ResultInput, type Side, evaluateResult } from '../src/tournaments/engine/match-result.js';
import { seededRng } from '../src/tournaments/engine/random.js';

loadEnv({ path: ['.env', '../.env'], quiet: true });
if (process.env.NODE_ENV === 'production') {
  console.error('❌ seed-results no se ejecuta en producción.');
  process.exit(1);
}

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });
const rng = seededRng(2026);
const between = (min: number, max: number) => min + Math.floor(rng() * (max - min + 1));
const TOURNAMENT = 'Copa Demo – Grupos + Eliminación';

/** Mayor serie verosímil para `caroms` en `innings` entradas, con la entrada en que la hizo. */
function highRun(caroms: number, innings: number): { run: number; inning: number | null } {
  if (caroms === 0) return { run: 0, inning: null };
  return { run: Math.min(caroms, Math.ceil(caroms / innings) + between(1, 5)), inning: between(1, innings) };
}

/** Las mismas entradas para los dos (empate en la contrasalida o límite de entradas). */
function evenResult(caromsA: number, caromsB: number, innings: number, extra: Partial<ResultInput> = {}): ResultInput {
  const [a, b] = [highRun(caromsA, innings), highRun(caromsB, innings)];
  return {
    breakSide: 'A', caromsA, caromsB, inningsA: innings, inningsB: innings,
    highRunA: a.run, highRunB: b.run, highRunInningA: a.inning, highRunInningB: b.inning, ...extra,
  };
}

/**
 * Resultado realista: el ganador llega a la distancia; el perdedor se queda corto.
 * Sale con la blanca A o B al azar (arrime). Si gana la blanca y no hay contrasalida, la amarilla
 * termina con una entrada menos; en los demás casos los dos juegan las mismas entradas.
 */
function winResult(winner: Side, target: number, inningsLimit: number, equalizingInning: boolean): ResultInput {
  const breakSide: Side = rng() < 0.5 ? 'A' : 'B';
  const innings = between(Math.ceil(target * 0.8), inningsLimit - 2);
  const loserInnings = winner === breakSide && !equalizingInning ? innings - 1 : innings;
  const loser = between(Math.floor(target * 0.45), target - 2);
  const w = highRun(target, innings);
  const l = highRun(loser, loserInnings);
  const forA = winner === 'A' ? { c: target, n: innings, h: w } : { c: loser, n: loserInnings, h: l };
  const forB = winner === 'B' ? { c: target, n: innings, h: w } : { c: loser, n: loserInnings, h: l };
  return {
    breakSide,
    caromsA: forA.c, caromsB: forB.c, inningsA: forA.n, inningsB: forB.n,
    highRunA: forA.h.run, highRunB: forB.h.run, highRunInningA: forA.h.inning, highRunInningB: forB.h.inning,
  };
}

const tx = <T>(fn: (db: Prisma.TransactionClient) => Promise<T>) => prisma.$transaction(fn, { timeout: 30_000 });

async function main() {
  const t = await prisma.tournament.findFirst({ where: { name: TOURNAMENT }, select: { id: true, status: true, startDate: true } });
  if (!t) throw new Error(`No existe "${TOURNAMENT}". Ejecuta primero: npm run db:seed:tournaments`);
  if (t.status !== 'EN_CURSO') throw new Error(`"${TOURNAMENT}" debe estar EN CURSO (está ${t.status}).`);
  const admin = await prisma.user.findFirst({ where: { role: 'SUPER_ADMIN' }, select: { id: true } });
  const userId = admin?.id ?? null;

  const loadPhases = () =>
    prisma.phase.findMany({
      where: { tournamentId: t.id },
      orderBy: { order: 'asc' },
      include: {
        groups: { orderBy: { name: 'asc' }, select: { id: true, name: true } },
        matches: { orderBy: { order: 'asc' }, select: { id: true, order: true, round: true, roundName: true, groupId: true, status: true, playerAId: true, playerBId: true } },
      },
    });

  // Fuerza de cada jugador (determinista): el más fuerte gana el 75% de las veces
  const strength = new Map<number, number>();
  const strengthOf = (id: number) => {
    if (!strength.has(id)) strength.set(id, rng());
    return strength.get(id)!;
  };
  const pickWinner = (a: number, b: number): Side => ((strengthOf(a) > strengthOf(b)) === rng() < 0.75 ? 'A' : 'B');
  const day = (offsetDays: number, hour: number) => new Date(t.startDate.getTime() + offsetDays * 86_400_000 + (hour + 5) * 3_600_000);

  let [groups, knockout] = await loadPhases();
  const groupRules = (groups.settings as unknown as PhaseSettings).rules;
  const koRules = (knockout.settings as unknown as PhaseSettings).rules;
  const groupEqualizing = hasEqualizingInning(groupRules, 'GRUPOS');
  const koEqualizing = hasEqualizingInning(koRules, 'ELIMINACION');
  let loaded = 0;

  // ── Grupos: mesa = grupo (A→1…), una jornada por franja horaria ──
  const pending = groups.matches.filter((m) => m.status === 'PENDIENTE');
  for (const [i, m] of pending.entries()) {
    const groupIndex = groups.groups.findIndex((g) => g.id === m.groupId);
    const when = day(Math.floor(((m.round ?? 1) - 1) / 2), 14 + ((m.round ?? 1) - 1) * 2);
    await tx((db) => scheduleMatch(db, m.id, { scheduledAt: when, tableNumber: groupIndex + 1 }, userId));
    const playedAt = new Date(when.getTime() + 90 * 60_000);

    if (i === 5) {
      await tx((db) => recordWalkover(db, m.id, { winnerSide: 'A', note: 'No se presentó' }, { userId }));
    } else {
      let result: ResultInput;
      if (i === 2) {
        // Empate: la blanca (A) llega a 30 y la amarilla iguala en la contrasalida
        result = evenResult(30, 30, 44);
      } else if (i === 9) {
        // Al límite de entradas sin que nadie llegue
        result = evenResult(27, 24, groupRules.inningsLimit ?? 50);
      } else {
        result = winResult(pickWinner(m.playerAId!, m.playerBId!), groupRules.distance, groupRules.inningsLimit ?? 60, groupEqualizing);
      }
      await tx((db) => saveResult(db, m.id, result, { userId, playedAt }));
    }
    loaded++;
  }

  // ── Cuartos (ya completados por la fase de grupos) ──
  [groups, knockout] = await loadPhases();
  const quarters = knockout.matches.filter((m) => m.round === 1);
  for (const [i, m] of quarters.entries()) {
    if (m.status !== 'PENDIENTE') continue;
    if (!m.playerAId || !m.playerBId) throw new Error(`P${m.order} sigue "por definir": revisa empates sin resolver en los grupos.`);
    const when = day(2, 16 + i);
    await tx((db) => scheduleMatch(db, m.id, { scheduledAt: when, tableNumber: i + 1 }, userId));
    const limit = koRules.inningsLimit ?? 50;
    let result: ResultInput;
    if (i === 1) {
      // Igualados al límite de entradas → desempate (no cuenta para promedios)
      result = evenResult(31, 31, limit, { tiebreakA: 2, tiebreakB: 1 });
    } else {
      result = winResult(pickWinner(m.playerAId, m.playerBId), koRules.distance, limit, koEqualizing);
    }
    const check = evaluateResult(result, {
      targetA: koRules.distance, targetB: koRules.distance, inningsLimit: koRules.inningsLimit, allowDraws: false, equalizingInning: koEqualizing,
    });
    if (!check.valid) throw new Error(`Resultado de ejemplo inválido en P${m.order}: ${check.errors[0].message}`);
    await tx((db) => saveResult(db, m.id, result, { userId, playedAt: new Date(when.getTime() + 2 * 3_600_000) }));
    loaded++;
  }

  // ── Semifinales: programadas; la primera EN JUEGO en la mesa 1 ──
  [groups, knockout] = await loadPhases();
  const semis = knockout.matches.filter((m) => m.round === 2);
  for (const [i, m] of semis.entries()) {
    if (m.status !== 'PENDIENTE') continue;
    await tx((db) => scheduleMatch(db, m.id, { scheduledAt: day(3, 18 + i * 2), tableNumber: i + 1 }, userId));
    if (i === 0) await tx((db) => setMatchStatus(db, m.id, 'EN_JUEGO', userId));
  }

  console.log(
    loaded
      ? `🎱 "${TOURNAMENT}": ${loaded} resultados cargados (grupos + cuartos) y la semifinal P${semis[0]?.order} en juego en la mesa 1.`
      : `↷ "${TOURNAMENT}" ya tenía los resultados de ejemplo; no se cargó nada.`,
  );
}

try {
  await main();
} catch (error) {
  if (error instanceof MatchOpError) console.error(`❌ ${error.message}`, error.details ?? '');
  else console.error('❌ Error en seed-results:', error);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
