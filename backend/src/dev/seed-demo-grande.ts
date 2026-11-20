/**
 * DATOS DE PRUEBA GRANDES para desarrollo (parte 4 del plan: turnos).
 *
 *   npm run db:seed:demo-grande          → borra los datos de una corrida anterior, los crea y los verifica
 *   npm run db:verify:demo-grande        → solo verifica (no cambia nada)
 *
 * Los jugadores de prueba que ya existen se REUTILIZAN (no se borran: pueden estar en torneos creados a mano).
 *
 * Crea, con los MISMOS servicios de Nest que usa la API (validaciones, sorteo, sync, auditoría):
 *  - 125 jugadores con nombres, ciudades de Colombia y categoría (12 con cuenta PLAYER; sin fotos);
 *  - Torneo A "Abierto de Prueba – Turnos": 113 inscritos en 3 turnos, grupos de 5, clasifican 3,
 *    eliminación con "los que clasifiquen" y ronda de ajuste. Todos los resultados de grupos (blanca,
 *    contrasalida, empates, un W.O. y un retiro), cuadro generado y la ronda de ajuste a medio jugar
 *    con una partida EN JUEGO;
 *  - Torneo B "Copa Hándicap": 16 jugadores de todas las categorías; la distancia de cada uno sale de su
 *    categoría y de la tabla del torneo (18–28). Grupos + eliminación, con partidas que decide la ventaja;
 *  - Torneo C "Torneo de Prueba – Sorteo": PROGRAMADO con 3 turnos sin sortear; el check-in del primer turno
 *    va a medias (10 presentes, 2 ausentes y 2 sin confirmar) para probar el cierre del check-in y el sorteo.
 * Al final comprueba (asserts) numeración de grupos, tablas, estadísticas, hándicap, clasificados,
 * ronda de ajuste y observaciones. Termina con código 1 si algo no cuadra.
 *
 * Vive en src/dev/ y corre compilado aparte (`tsc -p tsconfig.seed.json` → dist-seed/, sin tocar el dist/ del
 * servidor de desarrollo, que `nest build` borraría): Nest necesita los
 * metadatos de los decoradores, que tsx no genera, y una sola copia de @nestjs/core. ⚠️ No usar en producción.
 */
import { config as loadEnv } from 'dotenv';
import type { AuthUser } from '../auth/auth.types.js';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module.js';
import { MatchesService } from '../matches/matches.service.js';
import { PlayersService } from '../players/players.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { StatsService } from '../stats/stats.service.js';
import { adjustmentRound } from '../tournaments/engine/bracket.js';
import { countQualifiers } from '../tournaments/engine/build-fixture.js';
import {
  CATEGORY_LABELS,
  DEFAULT_CATEGORY_DISTANCES,
  PLAYER_CATEGORIES,
  type PlayerCategory,
} from '../tournaments/engine/categories.js';
import { groupLayout } from '../tournaments/engine/groups.js';
import { evaluateResult } from '../tournaments/engine/match-result.js';
import { seededRng } from '../tournaments/engine/random.js';
import { CheckInService } from '../tournaments/check-in.service.js';
import { ShiftsService } from '../tournaments/shifts.service.js';
import { TournamentsService } from '../tournaments/tournaments.service.js';
import { normalizeText } from '../common/utils/text.js';
import type { ResultInput, Side } from '../tournaments/engine/match-result.js';

loadEnv({ path: ['.env', '../.env'], quiet: true });
if (process.env.NODE_ENV === 'production') {
  console.error('❌ seed-demo-grande no se ejecuta en producción.');
  process.exit(1);
}
const ONLY_VERIFY = process.argv.includes('--solo-verificar');

export const NAME_A = 'Abierto de Prueba – Turnos';
export const NAME_B = 'Copa Hándicap';
export const NAME_C = 'Torneo de Prueba – Sorteo';
const DEMO_EMAIL = (n: number) => `demo.grande.${String(n).padStart(2, '0')}@example.com`;

// ─────────────────────────── Jugadores ───────────────────────────

const FIRST = [
  'Andrés', 'José', 'Martín', 'Óscar', 'Sofía', 'Julián', 'Sebastián', 'Iván', 'Raúl', 'Héctor', 'Nicolás', 'Tomás',
  'Joaquín', 'Simón', 'Ramón', 'Germán', 'Fabián', 'Darío', 'Mónica', 'Lucía', 'María José', 'Ángela', 'Inés',
  'Valentina', 'Camilo', 'Felipe', 'Santiago', 'Daniela', 'Natalia', 'Carlos', 'Jorge', 'Luis', 'Diego', 'Juan Pablo',
  'Alejandro', 'Ricardo', 'Hernán', 'Gonzalo', 'Álvaro', 'Efraín', 'Rubén', 'Édgar', 'Wilson', 'Jhon Jairo', 'Nelson',
  'Orlando', 'Gustavo', 'Fernando', 'Esteban', 'Yesid',
];
const LAST = [
  'Gómez', 'Rodríguez', 'Martínez', 'Hernández', 'López', 'García', 'Pérez', 'Sánchez', 'Ramírez', 'Muñoz', 'Díaz',
  'Álvarez', 'Jiménez', 'Vásquez', 'Castaño', 'Ospina', 'Restrepo', 'Zuluaga', 'Giraldo', 'Montoya', 'Londoño', 'Peña',
  'Patiño', 'Guzmán', 'Ibáñez', 'Quiñónez', 'Bermúdez', 'Cárdenas', 'Suárez', 'Benítez', 'Rincón', 'Chávez', 'Mejía',
  'Echeverri', 'Arango', 'Salazar', 'Valencia', 'Cortés', 'Durán', 'Núñez',
];
const CITIES = [
  'Bogotá', 'Medellín', 'Cali', 'Barranquilla', 'Cartagena', 'Bucaramanga', 'Pereira', 'Manizales', 'Cúcuta', 'Ibagué',
  'Pasto', 'Montería', 'Villavicencio', 'Neiva', 'Popayán', 'Santa Marta', 'Tuluá', 'Sogamoso', 'Armenia', 'Valledupar',
];
const PLAYER_COUNT = 125;
const ACCOUNTS = 12;

/** Reparto de categorías (pesos): más jugadores en las categorías bajas, pocos en Élite. */
const CATEGORY_WEIGHTS: [PlayerCategory, number][] = [
  ['ESPECIAL', 12], ['TERCERA', 30], ['SEGUNDA', 24], ['SEGUNDA_ASCENSO', 15], ['PRIMERA', 12], ['ELITE', 7],
];
/** Jugadores de la Copa Hándicap (índices 97–112): todas las categorías, para que se vea la tabla completa. */
const B_FROM = 97;
const B_CATEGORIES: PlayerCategory[] = [
  'ELITE', 'PRIMERA', 'SEGUNDA_ASCENSO', 'SEGUNDA', 'TERCERA', 'ESPECIAL', 'PRIMERA', 'TERCERA',
  'SEGUNDA', 'SEGUNDA_ASCENSO', 'ESPECIAL', 'ELITE', 'TERCERA', 'SEGUNDA', 'PRIMERA', 'SEGUNDA_ASCENSO',
];

/** Nombres, ciudades y categorías deterministas (los mismos en cada corrida: así se pueden borrar y recrear). */
export function demoPlayers(): { name: string; city: string; category: PlayerCategory }[] {
  const rng = seededRng(41);
  const pick = <T>(list: readonly T[]) => list[Math.floor(rng() * list.length)];
  const names = new Set<string>();
  const out: { name: string; city: string; category: PlayerCategory }[] = [];
  const catRng = seededRng(43); // aparte, para no cambiar los nombres de corridas anteriores
  const total = CATEGORY_WEIGHTS.reduce((sum, [, w]) => sum + w, 0);
  const pickCategory = () => {
    let r = catRng() * total;
    for (const [c, w] of CATEGORY_WEIGHTS) if ((r -= w) < 0) return c;
    return 'TERCERA';
  };
  while (out.length < PLAYER_COUNT) {
    const a = pick(LAST);
    let b = pick(LAST);
    while (b === a) b = pick(LAST);
    const name = `${pick(FIRST)} ${a} ${b}`;
    if (names.has(name)) continue;
    names.add(name);
    const i = out.length;
    const category = i >= B_FROM && i < B_FROM + B_CATEGORIES.length ? B_CATEGORIES[i - B_FROM] : pickCategory();
    out.push({ name, city: pick(CITIES), category });
  }
  return out;
}

const VENUES = [
  { id: 'central', name: 'Club Central de Billares', city: 'Bogotá', address: 'Cra 13 # 63-20', tableCount: 8 },
  { id: 'diamante', name: 'Billares El Diamante', city: 'Bogotá', address: 'Cl 72 # 11-40', tableCount: 6 },
];

// ─────────────────────────── Resultados válidos ───────────────────────────

interface MatchRules {
  targetA: number;
  targetB: number;
  inningsLimit: number | null;
  allowDraws: boolean;
  equalizingInning: boolean;
  advantageA: number;
  advantageB: number;
}

type Scenario = 'GANA_BLANCA' | 'GANA_AMARILLA' | 'EMPATE_CONTRASALIDA' | 'LIMITE' | 'VENTAJA_DECIDE';

class ResultMaker {
  private readonly rng = seededRng(2026);
  int = (min: number, max: number) => min + Math.floor(this.rng() * (max - min + 1));
  chance = (p: number) => this.rng() < p;

  /** Mayor serie verosímil y su entrada (respeta ceil(car/entradas) ≤ serie ≤ car). */
  private run(caroms: number, innings: number) {
    if (caroms === 0) return { run: 0, inning: null };
    const min = Math.ceil(caroms / innings);
    return { run: Math.min(caroms, min + this.int(0, 4)), inning: this.int(1, innings) };
  }

  /** Arma un resultado del escenario pedido y lo valida con evaluateResult (el mismo validador del servicio). */
  make(rules: MatchRules, scenario: Scenario, winner?: Side): ResultInput {
    for (let attempt = 0; attempt < 200; attempt++) {
      const input = this.attempt(rules, scenario, winner);
      if (!input) continue;
      const ev = evaluateResult(input, { ...rules });
      if (!ev.valid) continue;
      if (scenario === 'EMPATE_CONTRASALIDA' && ev.winnerSide !== null) continue;
      if (scenario === 'VENTAJA_DECIDE') {
        const w = ev.winnerSide;
        if (!w || ev.decidedBy !== 'LIMITE_ENTRADAS') continue;
        const [wc, lc] = w === 'A' ? [input.caromsA, input.caromsB] : [input.caromsB, input.caromsA];
        if (wc >= lc) continue; // la ventaja decide: el ganador tiene MENOS carambolas reales
      }
      if (winner && ev.winnerSide !== winner) continue;
      return input;
    }
    throw new Error(`No se pudo generar un resultado ${scenario} para ${JSON.stringify(rules)}`);
  }

  private attempt(r: MatchRules, scenario: Scenario, winner?: Side): ResultInput | null {
    const limit = r.inningsLimit ?? 40;
    const target = (s: Side) => (s === 'A' ? r.targetA : r.targetB);
    const build = (white: Side, c: Record<Side, number>, n: Record<Side, number>): ResultInput => {
      const a = this.run(c.A, Math.max(1, n.A));
      const b = this.run(c.B, Math.max(1, n.B));
      return {
        breakSide: white,
        caromsA: c.A, caromsB: c.B, inningsA: n.A, inningsB: n.B,
        highRunA: a.run, highRunB: b.run, highRunInningA: a.inning, highRunInningB: b.inning,
      };
    };
    const white: Side = this.chance(0.5) ? 'A' : 'B';
    const yellow: Side = white === 'A' ? 'B' : 'A';
    const reachInnings = (t: number) => this.int(Math.max(1, Math.ceil(t * 0.6)), limit - 1);

    switch (scenario) {
      case 'GANA_BLANCA': {
        const w = winner ?? white;
        if (w !== white) return null;
        const n = reachInnings(target(white));
        const yN = r.equalizingInning ? n : n - 1;
        if (yN < 0) return null;
        const yC = yN === 0 ? 0 : this.int(Math.floor(target(yellow) * 0.3), target(yellow) - 1);
        return build(white, { [white]: target(white), [yellow]: yC } as Record<Side, number>, { [white]: n, [yellow]: yN } as Record<Side, number>);
      }
      case 'GANA_AMARILLA': {
        const w = winner ?? yellow;
        if (w !== yellow) return null;
        const n = reachInnings(target(yellow));
        const wC = this.int(Math.floor(target(white) * 0.3), target(white) - 1);
        return build(white, { [white]: wC, [yellow]: target(yellow) } as Record<Side, number>, { [white]: n, [yellow]: n } as Record<Side, number>);
      }
      case 'EMPATE_CONTRASALIDA': {
        const n = reachInnings(Math.max(r.targetA, r.targetB));
        return build(white, { A: r.targetA, B: r.targetB }, { A: n, B: n });
      }
      case 'LIMITE':
      case 'VENTAJA_DECIDE': {
        if (r.inningsLimit === null) return null;
        const cA = this.int(Math.floor(r.targetA * 0.4), r.targetA - 1);
        const cB = this.int(Math.floor(r.targetB * 0.4), r.targetB - 1);
        if (cA + r.advantageA === cB + r.advantageB) return null; // sin empates al límite
        return build(white, { A: cA, B: cB }, { A: limit, B: limit });
      }
    }
  }

  /** Escenario al azar para una partida normal. */
  pick(rules: MatchRules): Scenario {
    const x = this.rng();
    if (rules.allowDraws && rules.equalizingInning && x < 0.08) return 'EMPATE_CONTRASALIDA';
    if (x < 0.22) return 'LIMITE';
    return x < 0.62 ? 'GANA_BLANCA' : 'GANA_AMARILLA';
  }
}

// ─────────────────────────── Siembra ───────────────────────────

interface Ctx {
  prisma: PrismaService;
  tournaments: TournamentsService;
  shifts: ShiftsService;
  checkIn: CheckInService;
  matches: MatchesService;
  players: PlayersService;
  stats: StatsService;
  user: AuthUser;
}

const log = (msg: string) => console.log(msg);

async function cleanPrevious(c: Ctx) {
  const old = await c.prisma.tournament.findMany({ where: { name: { in: [NAME_A, NAME_B, NAME_C] } }, select: { id: true, name: true } });
  if (old.length) {
    await c.prisma.tournament.deleteMany({ where: { id: { in: old.map((t) => t.id) } } });
    log(`↺ Borrados los torneos de una corrida anterior: ${old.map((t) => t.name).join(', ')}`);
  }
  // Los jugadores de prueba NO se borran: pueden estar en torneos creados a mano (se reutilizan en createPlayers)
}

/**
 * Crea los jugadores de prueba que falten. Los que ya existen (mismo nombre) se reutilizan con su id,
 * su cuenta y su historial (pueden estar inscritos en torneos creados a mano); solo se les pone la
 * categoría prevista.
 */
async function createPlayers(c: Ctx) {
  const ids: number[] = [];
  const credentials: { name: string; email: string; password: string }[] = [];
  let reused = 0;
  for (const [i, p] of demoPlayers().entries()) {
    const existing = await c.prisma.player.findFirst({ where: { nameNormalized: normalizeText(p.name) }, select: { id: true } });
    if (existing) {
      await c.players.update(existing.id, { category: p.category } as never);
      ids.push(existing.id);
      reused++;
      continue;
    }
    const email = i < ACCOUNTS ? DEMO_EMAIL(i + 1) : undefined;
    const created = await c.players.create({ name: p.name, city: p.city, category: p.category, ...(email ? { email } : {}) } as never);
    ids.push(created.player.id);
    if (email && created.temporaryPassword) credentials.push({ name: p.name, email, password: created.temporaryPassword });
  }
  const perCategory = PLAYER_CATEGORIES.map((cat) => `${CATEGORY_LABELS[cat]} ${demoPlayers().filter((p) => p.category === cat).length}`);
  log(`✔ ${ids.length} jugadores (${reused} ya existían y se reutilizaron; ${credentials.length} cuentas PLAYER nuevas). Categorías: ${perCategory.join(' · ')}.`);
  return { ids, credentials };
}

async function rulesOf(c: Ctx, matchId: number): Promise<MatchRules> {
  const d = await c.matches.findAdmin(matchId);
  return {
    targetA: d.rules.targetA,
    targetB: d.rules.targetB,
    inningsLimit: d.rules.inningsLimit,
    allowDraws: d.rules.allowDraws,
    equalizingInning: d.rules.equalizingInning,
    advantageA: d.rules.advantageA,
    advantageB: d.rules.advantageB,
  };
}

async function play(c: Ctx, maker: ResultMaker, matchId: number, scenario?: Scenario, winner?: Side) {
  const rules = await rulesOf(c, matchId);
  // La ventaja solo puede ganarle a alguien con MÁS carambolas reales si es de 2 o más
  const wanted = scenario === 'VENTAJA_DECIDE' && Math.abs(rules.targetA - rules.targetB) < 2 ? 'LIMITE' : scenario;
  const input = maker.make(rules, wanted ?? maker.pick(rules), winner);
  await c.matches.saveResult(matchId, input as never, c.user);
}

/** Partidas pendientes de una fase con los dos jugadores conocidos (en orden P1, P2…). */
async function pendingMatches(c: Ctx, tournamentId: number, phaseOrder: number, extra: object = {}) {
  return c.prisma.match.findMany({
    where: { phase: { tournamentId, order: phaseOrder }, status: 'PENDIENTE', playerAId: { not: null }, playerBId: { not: null }, ...extra },
    orderBy: [{ order: 'asc' }, { id: 'asc' }],
    select: { id: true, groupId: true, playerAId: true, playerBId: true, round: true },
  });
}

/** Empates que ningún criterio separa: se fija el orden como lo haría un ADMIN (sorteo). */
async function resolveTies(c: Ctx, tournamentId: number) {
  for (let i = 0; i < 10; i++) {
    const d = await c.tournaments.findAdmin(tournamentId);
    if (!d.unresolvedTies.length) return;
    const tie = d.unresolvedTies[0];
    await c.matches.resolveTie(
      tournamentId,
      { phaseId: tie.phaseId, groupId: tie.groupId, playerIds: tie.playerIds, note: 'Sorteo con moneda (datos de prueba)' } as never,
      c.user,
    );
    log(`  · Empate resuelto por sorteo: ${tie.players.map((p) => p.name).join(' / ')}`);
  }
}

const RULES_BASE = {
  distance: 20, inningsLimit: 30, allowDraws: true, points: { win: 2, draw: 1, loss: 0 },
  tiebreakers: ['POINTS', 'GENERAL_AVERAGE', 'HIGH_RUN'], handicap: false, equalizingInning: true,
};

async function seedTournamentA(c: Ctx, players: number[]) {
  const maker = new ResultMaker();
  const config = {
    version: 1,
    rules: RULES_BASE,
    phases: [
      { type: 'GRUPOS', name: 'Fase de grupos', groups: { mode: 'PLAYERS_PER_GROUP', value: 5 }, legs: 1, qualifiersPerGroup: 3, bestRanked: null },
      { type: 'ELIMINACION', name: 'Eliminación', entrants: 'AUTO', pairing: 'RANKED', thirdPlaceMatch: false, overrides: { equalizingInning: false } },
    ],
  };
  const t = await c.tournaments.create(
    {
      name: NAME_A,
      description: 'Datos de prueba: 113 jugadores en 3 turnos, grupos de 5, clasifican 3 y ronda de ajuste.',
      startDate: '2026-11-26', endDate: '2026-11-29', venues: VENUES, config,
    } as never,
    c.user,
  );
  const id = t.id;
  // Turnos (se crean fuera de orden a propósito: la numeración sigue la hora, no la creación)
  const s3 = (await c.shifts.create(id, { startsAt: '2026-11-27T19:00:00.000Z', tables: [{ venueId: 'diamante', tables: [1, 2, 3, 4, 5, 6] }, { venueId: 'central', tables: [7, 8] }] } as never)).shifts[0].id;
  const s1 = (await c.shifts.create(id, { startsAt: '2026-11-26T19:00:00.000Z', tables: [{ venueId: 'central', tables: [1, 2, 3, 4, 5, 6] }] } as never)).shifts[0].id;
  const s2Detail = await c.shifts.create(id, { startsAt: '2026-11-27T00:00:00.000Z', tables: [{ venueId: 'central', tables: [1, 2, 3, 4, 5, 6, 7, 8] }] } as never);
  const s2 = s2Detail.shifts.find((s) => s.id !== s1 && s.id !== s3)!.id;
  // 113 inscritos: 40 + 38 + 35, con 6 cabezas de serie
  const entrants = players.slice(0, 113);
  for (const [i, playerId] of entrants.entries()) {
    const shiftId = i < 40 ? s1 : i < 78 ? s2 : s3;
    await c.tournaments.enroll(id, { playerId, seed: i % 19 === 0 ? i / 19 + 1 : null, shiftId } as never);
  }
  await c.tournaments.generateFixture(id);
  // Sorteo fuera de orden (2.º, 3.º y 1.º): los grupos se renumeran por la hora de los turnos
  for (const [k, shiftId] of [s2, s3, s1].entries()) await c.shifts.draw(id, shiftId, {} as never, seededRng(100 + k));
  await c.tournaments.changeStatus(id, 'PROGRAMADO');
  await c.tournaments.changeStatus(id, 'EN_CURSO');
  log(`✔ ${NAME_A}: 3 turnos, ${entrants.length} inscritos, grupos sorteados.`);

  // Resultados de grupos: un W.O. (turno 1), un retiro (turno 2) y el resto con resultados variados
  const groups = await c.prisma.group.findMany({ where: { phase: { tournamentId: id } }, orderBy: { number: 'asc' }, include: { players: true } });
  const woMatch = (await pendingMatches(c, id, 1, { groupId: groups[0].id }))[0];
  await c.matches.walkover(woMatch.id, { winnerSide: 'A', note: 'No se presentó' } as never, c.user);
  const retireGroup = groups.find((g) => g.shiftId === s2 && g.players.length === 5)!;
  const retiree = await c.prisma.tournamentPlayer.findUniqueOrThrow({ where: { id: retireGroup.players[0].tournamentPlayerId } });
  // El que se retira juega 2 partidas y después se retira (sus pendientes las gana el rival)
  const his = (await pendingMatches(c, id, 1, { groupId: retireGroup.id })).filter((m) => m.playerAId === retiree.playerId || m.playerBId === retiree.playerId);
  for (const m of his.slice(0, 2)) await play(c, maker, m.id);
  await c.matches.retire(id, retiree.id, { reason: 'Lesión en la muñeca' } as never, c.user);
  let played = 0;
  for (const m of await pendingMatches(c, id, 1)) {
    await play(c, maker, m.id);
    if (++played % 50 === 0) log(`  · ${played} resultados de grupos cargados…`);
  }
  await resolveTies(c, id);
  log(`✔ ${NAME_A}: ${played + 3} partidas de grupos jugadas (1 W.O., 1 retiro).`);

  // Cuadro con los que clasificaron y la ronda de ajuste a medio jugar
  await c.tournaments.generateBracket(id);
  // Con el cuadro ya generado importa el orden "Clasificado nº k": aparecen empates entre grupos
  await resolveTies(c, id);
  const adjustment = await pendingMatches(c, id, 2, { round: 1 });
  const half = Math.max(1, Math.floor(adjustment.length / 2));
  for (const m of adjustment.slice(0, half)) await play(c, maker, m.id);
  const live = adjustment[half];
  if (live) {
    await c.matches.schedule(live.id, { tableNumber: 1, venueName: 'Club Central de Billares' } as never, c.user);
    await c.matches.setStatus(live.id, 'EN_JUEGO', c.user);
  }
  log(`✔ ${NAME_A}: cuadro generado, ${half} de ${adjustment.length} partidas de la ronda de ajuste jugadas y 1 EN JUEGO.`);
  return id;
}

async function seedTournamentB(c: Ctx, players: number[]) {
  const maker = new ResultMaker();
  const config = {
    version: 1,
    rules: { ...RULES_BASE, handicap: true },
    phases: [
      { type: 'GRUPOS', name: 'Grupos', groups: { mode: 'PLAYERS_PER_GROUP', value: 4 }, legs: 1, qualifiersPerGroup: 2, bestRanked: null },
      { type: 'ELIMINACION', name: 'Eliminación', entrants: 8, pairing: 'GROUP_CROSS', thirdPlaceMatch: true },
    ],
  };
  const t = await c.tournaments.create(
    {
      name: NAME_B,
      description: 'Datos de prueba: hándicap por categoría (Especial 18 … Élite 28).',
      startDate: '2026-11-20', endDate: '2026-11-22', venues: [VENUES[1]], config,
      categoryDistances: DEFAULT_CATEGORY_DISTANCES,
    } as never,
    c.user,
  );
  const id = t.id;
  // Sin "category": cada uno se inscribe con la de su ficha y la distancia sale de la tabla del torneo
  for (const [i, playerId] of players.slice(B_FROM, B_FROM + 16).entries()) {
    await c.tournaments.enroll(id, { playerId, seed: i < 4 ? i + 1 : null } as never);
  }
  await c.tournaments.generateFixture(id, seededRng(7));
  await c.tournaments.changeStatus(id, 'PROGRAMADO');
  await c.tournaments.changeStatus(id, 'EN_CURSO');
  // Grupos: en cada grupo al menos una partida la decide la ventaja (al límite, con menos carambolas reales)
  const decidedGroups = new Set<number>();
  for (const m of await pendingMatches(c, id, 1)) {
    const rules = await rulesOf(c, m.id);
    const handicapGap = Math.abs(rules.targetA - rules.targetB) >= 2;
    if (handicapGap && !decidedGroups.has(m.groupId!)) {
      await play(c, maker, m.id, 'VENTAJA_DECIDE');
      decidedGroups.add(m.groupId!);
    } else {
      await play(c, maker, m.id);
    }
  }
  await resolveTies(c, id);
  // Cuartos completos; semifinales pendientes
  for (const m of await pendingMatches(c, id, 2, { round: 1 })) await play(c, maker, m.id, maker.chance(0.5) ? 'VENTAJA_DECIDE' : undefined);
  log(`✔ ${NAME_B}: 16 jugadores con hándicap por categoría, grupos y cuartos jugados (${decidedGroups.size} grupos con una partida decidida por la ventaja).`);
  return id;
}

async function seedTournamentC(c: Ctx, players: number[]) {
  const config = {
    version: 1,
    rules: RULES_BASE,
    phases: [
      { type: 'GRUPOS', name: 'Fase de grupos', groups: { mode: 'PLAYERS_PER_GROUP', value: 4 }, legs: 1, qualifiersPerGroup: 2, bestRanked: null },
      { type: 'ELIMINACION', name: 'Eliminación', entrants: 'AUTO', pairing: 'RANKED', thirdPlaceMatch: false },
    ],
  };
  const t = await c.tournaments.create(
    { name: NAME_C, description: 'Para probar el check-in y el sorteo por turnos.', startDate: '2026-12-10', endDate: '2026-12-11', venues: VENUES, config } as never,
    c.user,
  );
  const id = t.id;
  const s1 = (await c.shifts.create(id, { startsAt: '2026-12-10T19:00:00.000Z', tables: [{ venueId: 'central', tables: [1, 2] }] } as never)).shifts[0].id;
  const after2 = await c.shifts.create(id, { startsAt: '2026-12-11T00:00:00.000Z', tables: [{ venueId: 'central', tables: [1, 2, 3, 4] }, { venueId: 'diamante', tables: [1, 2] }] } as never);
  const s2 = after2.shifts.find((s) => s.id !== s1)!.id;
  const after3 = await c.shifts.create(id, { startsAt: '2026-12-11T15:00:00.000Z', tables: [{ venueId: 'diamante', tables: [1, 2, 3] }] } as never);
  const s3 = after3.shifts.find((s) => s.id !== s1 && s.id !== s2)!.id;
  // 14 + 12 + 9 = 35 inscritos (el primer turno: 4 grupos y 2 mesas → avisará al sortear)
  const list = [...players.slice(113), ...players.slice(0, 23)];
  for (const [i, playerId] of list.entries()) {
    await c.tournaments.enroll(id, { playerId, shiftId: i < 14 ? s1 : i < 26 ? s2 : s3, seed: i === 0 ? 1 : null } as never);
  }
  await c.tournaments.generateFixture(id); // solo las fases: los grupos los sortea el dueño
  await c.tournaments.changeStatus(id, 'PROGRAMADO');
  // Check-in del primer turno a medias: 10 presentes, 2 ausentes y 2 sin confirmar (por orden de nombre)
  const first = (await c.tournaments.findAdmin(id)).enrollments
    .filter((e) => e.shiftId === s1)
    .sort((a, b) => a.player.name.localeCompare(b.player.name, 'es'));
  for (const [i, e] of first.entries()) {
    if (i < 10) await c.checkIn.set(id, e.id, 'PRESENTE', c.user.id);
    else if (i < 12) await c.checkIn.set(id, e.id, 'AUSENTE', c.user.id);
  }
  log(`✔ ${NAME_C}: PROGRAMADO con 3 turnos y ${list.length} inscritos sin sortear; check-in del primer turno a medias.`);
  return id;
}

// ─────────────────────────── Verificación ───────────────────────────

class Checker {
  readonly failures: string[] = [];
  passed = 0;
  ok(cond: unknown, what: string) {
    if (cond) this.passed++;
    else this.failures.push(what);
  }
  eq(actual: unknown, expected: unknown, what: string) {
    const a = JSON.stringify(actual);
    const e = JSON.stringify(expected);
    this.ok(a === e, `${what}: esperaba ${e}, salió ${a}`);
  }
}

type Detail = Awaited<ReturnType<TournamentsService['findAdmin']>>;

/** Tabla de un grupo recalculada A MANO desde las partidas (independiente de standings.ts). */
function recompute(group: Detail['phases'][number]['groups'][number], matches: Detail['phases'][number]['matches'], points: { win: number; draw: number; loss: number }) {
  const rows = new Map<number, { played: number; won: number; drawn: number; lost: number; points: number; caroms: number; innings: number; highRun: number }>();
  for (const p of group.players) rows.set(p.player.id, { played: 0, won: 0, drawn: 0, lost: 0, points: 0, caroms: 0, innings: 0, highRun: 0 });
  for (const m of matches.filter((x) => x.groupId === group.id && x.status === 'FINALIZADA')) {
    for (const side of ['A', 'B'] as const) {
      const me = (side === 'A' ? m.a : m.b).player!.id;
      const r = rows.get(me)!;
      r.played++;
      const won = m.result.winnerId === me;
      const drawn = m.result.winnerId === null && m.result.outcome === 'NORMAL';
      if (won) { r.won++; r.points += points.win; } else if (drawn) { r.drawn++; r.points += points.draw; } else { r.lost++; r.points += points.loss; }
      const caroms = side === 'A' ? m.result.caromsA : m.result.caromsB;
      const innings = side === 'A' ? m.result.inningsA : m.result.inningsB;
      if (m.result.outcome === 'NORMAL' && caroms !== null && innings) {
        r.caroms += caroms; // carambolas REALES (la ventaja del hándicap nunca entra)
        r.innings += innings;
        r.highRun = Math.max(r.highRun, (side === 'A' ? m.result.highRunA : m.result.highRunB) ?? 0);
      }
    }
  }
  return rows;
}

async function checkTables(c: Ctx, chk: Checker, d: Detail) {
  const points = d.config.rules.points;
  const groupPhase = d.phases[0];
  for (const g of groupPhase.groups) {
    const expected = recompute(g, groupPhase.matches, points);
    for (const row of g.standings) {
      const e = expected.get(row.playerId)!;
      const avg = e.innings ? Math.round((e.caroms / e.innings) * 1000) / 1000 : 0;
      chk.eq(
        [row.played, row.won, row.drawn, row.lost, row.points, row.caromsFor, row.innings, row.highRun, row.average],
        [e.played, e.won, e.drawn, e.lost, e.points, e.caroms, e.innings, e.highRun, avg],
        `${d.name} · ${g.name} · tabla de ${row.player.name}`,
      );
    }
    // Las estadísticas del perfil de cada jugador (fase de grupos) son las mismas de la tabla
    for (const row of g.standings) {
      const s = await c.stats.playerStats(row.playerId);
      const phase = s.tournaments.find((t) => t.id === d.id)?.phases.find((p) => p.phaseId === groupPhase.id)?.stats;
      chk.ok(phase, `${d.name} · perfil de ${row.player.name}: falta la fase de grupos`);
      if (phase) {
        chk.eq(
          [phase.played, phase.won, phase.drawn, phase.lost, phase.caroms, phase.innings, phase.highRun, phase.average],
          [row.played, row.won, row.drawn, row.lost, row.caromsFor, row.innings, row.highRun, row.average],
          `${d.name} · perfil vs tabla de ${row.player.name}`,
        );
      }
    }
  }
}

async function verifyA(c: Ctx, chk: Checker, id: number) {
  const d = await c.tournaments.findAdmin(id);
  const gp = d.phases[0];
  const shifts = d.shifts;
  // Numeración global: Grupo 1…N consecutivos, por la hora de los turnos
  chk.eq(gp.groups.map((g) => g.name), gp.groups.map((_, i) => `Grupo ${i + 1}`), 'A · nombres de grupos consecutivos');
  let next = 1;
  for (const s of shifts) {
    const own = gp.groups.filter((g) => g.shiftId === s.id);
    const players = d.enrollments.filter((e) => e.shiftId === s.id).length;
    chk.eq(own.map((g) => g.number), own.map((_, i) => next + i), `A · números del turno ${s.startsAt.toISOString()}`);
    chk.eq(own.map((g) => g.players.length).sort((x, y) => x - y), [...groupLayout(players, { mode: 'PLAYERS_PER_GROUP', value: 5 }).sizes].sort((x, y) => x - y), `A · tamaños del turno ${s.id}`);
    for (const g of own) {
      for (const m of g.players) chk.eq(d.enrollments.find((e) => e.id === m.enrollmentId)?.shiftId, s.id, `A · ${m.player.name} juega en su turno`);
      // Las partidas del grupo: hora del turno y mesa del grupo
      const gm = gp.matches.filter((m) => m.groupId === g.id);
      chk.ok(gm.every((m) => m.scheduledAt?.getTime() === s.startsAt.getTime() && m.tableNumber === g.table?.tableNumber), `A · ${g.name}: hora y mesa de sus partidas`);
    }
    // Mesas: equilibradas, y aviso si hay más grupos que mesas
    const perTable = new Map<string, number>();
    for (const g of own) perTable.set(`${g.table?.venueName}#${g.table?.tableNumber}`, (perTable.get(`${g.table?.venueName}#${g.table?.tableNumber}`) ?? 0) + 1);
    chk.ok(Math.max(...perTable.values()) - Math.min(...perTable.values()) <= 1, `A · turno ${s.id}: mesas equilibradas`);
    chk.eq(s.tableWarning !== null, own.length > s.tableCount, `A · turno ${s.id}: aviso de mesas compartidas`);
    next += own.length;
  }
  chk.ok(shifts.some((s) => s.tableWarning), 'A · algún turno tiene más grupos que mesas');
  chk.eq(d.unresolvedTies.length, 0, 'A · sin empates pendientes');
  chk.ok(gp.groups.some((g) => g.players.length === 4), 'A · hay grupos de 4');

  await checkTables(c, chk, d);

  // Casos especiales cargados
  const finished = gp.matches.filter((m) => m.status === 'FINALIZADA');
  chk.ok(finished.length === gp.matches.length, 'A · todos los resultados de grupos cargados');
  chk.ok(finished.some((m) => m.result.outcome === 'WO' && !m.result.isAutomatic), 'A · hay un W.O.');
  chk.ok(finished.some((m) => m.result.outcome === 'RETIRO' && m.result.isAutomatic), 'A · hay partidas ganadas por retiro');
  chk.ok(finished.some((m) => m.result.outcome === 'NORMAL' && m.result.winnerId === null), 'A · hay empates (contrasalida)');
  chk.ok(finished.some((m) => m.result.breakSide === 'A') && finished.some((m) => m.result.breakSide === 'B'), 'A · sale con la blanca A y B');

  // Clasificados, directos y ronda de ajuste
  const withdrawn = new Set(d.enrollments.filter((e) => e.withdrawnAt).map((e) => e.player.id));
  const eligible = gp.groups.map((g) => g.players.filter((p) => !withdrawn.has(p.player.id)).length);
  const q = countQualifiers(eligible, 3, null);
  const adj = adjustmentRound(q);
  const ko = d.phases[1];
  chk.eq((ko.settings as { bracket?: { entrants: number } } | null)?.bracket?.entrants, q, 'A · lugares del cuadro = clasificados');
  chk.eq(d.autoBracket?.qualifiers, q, 'A · clasificados de "Generar cuadro"');
  const round1 = ko.matches.filter((m) => m.round === 1);
  chk.eq(round1.length, adj.adjustmentMatches, 'A · partidas de la ronda de ajuste');
  chk.ok(round1.every((m) => m.roundName === 'Ronda de ajuste'), 'A · la primera ronda se llama "Ronda de ajuste"');
  chk.eq(ko.matches.filter((m) => m.round === 2)[0]?.roundName, `Ronda de ${adj.nextRound}`, 'A · ronda siguiente');
  const directs = ko.matches.filter((m) => m.round === 2).flatMap((m) => [m.a, m.b]).filter((s) => s.sourceType === 'QUALIFIER');
  chk.eq(directs.length, adj.direct, 'A · directos a la ronda siguiente');
  chk.ok(round1.every((m) => (m.a.rank ?? 0) + (m.b.rank ?? 0) === q + adj.direct + 1), 'A · ajuste mejor contra peor');
  chk.eq(ko.matches.filter((m) => m.status === 'EN_JUEGO').length, 1, 'A · una partida EN JUEGO');
  chk.ok(round1.some((m) => m.status === 'FINALIZADA') && round1.some((m) => m.status === 'PENDIENTE'), 'A · ronda de ajuste a medio jugar');

  // Observaciones: tabla general y por grupo
  const overall = gp.overallStandings;
  const label = (seed: number | null) =>
    seed === null ? 'Eliminado' : seed <= adj.direct ? `Directo a ronda de ${adj.nextRound}` : 'Ronda de ajuste';
  for (const r of overall) chk.eq(r.observation, label(r.seed), `A · observación de ${r.player.name} (#${r.seed ?? '–'})`);
  chk.eq(overall.filter((r) => r.observation?.startsWith('Directo')).length, adj.direct, 'A · cuántos "Directo"');
  chk.eq(overall.filter((r) => r.observation === 'Ronda de ajuste').length, adj.adjustmentPlayers, 'A · cuántos "Ronda de ajuste"');
  chk.eq(overall.filter((r) => r.observation === 'Eliminado').length, overall.length - q, 'A · cuántos "Eliminado"');
  for (const g of gp.groups) for (const r of g.standings) chk.eq(r.observation, overall.find((o) => o.playerId === r.playerId)?.observation, `A · observación por grupo de ${r.player.name}`);
  return { q, adj, groups: gp.groups.length };
}

async function verifyB(c: Ctx, chk: Checker, id: number) {
  const d = await c.tournaments.findAdmin(id);
  await checkTables(c, chk, d);
  // Hándicap por categoría: la distancia de cada inscrito = tabla del torneo[su categoría] = la de su ficha
  chk.eq(d.categoryDistances, DEFAULT_CATEGORY_DISTANCES, 'B · tabla de distancias por categoría');
  for (const e of d.enrollments) {
    chk.ok(e.category !== null, `B · ${e.player.name} tiene categoría`);
    chk.eq(e.category, e.player.category, `B · ${e.player.name} se inscribió con la categoría de su ficha`);
    chk.eq(e.targetPoints, e.category ? d.categoryDistances![e.category] : null, `B · distancia de ${e.player.name} según su categoría`);
    chk.ok(e.hasPlayed, `B · ${e.player.name} ya jugó (su categoría queda fija)`);
  }
  chk.eq(new Set(d.enrollments.map((e) => e.category)).size, PLAYER_CATEGORIES.length, 'B · están las 6 categorías');
  chk.ok(!d.allowedActions.editCategoryDistances, 'B · la tabla quedó bloqueada (ya se jugó)');
  // Las ventajas de cada partida salen de las distancias por categoría
  for (const m of d.phases.flatMap((p) => p.matches).filter((x) => x.a.player && x.b.player)) {
    const dist = (pid: number) => d.enrollments.find((e) => e.player.id === pid)!.targetPoints!;
    const [ta, tb] = [dist(m.a.player!.id), dist(m.b.player!.id)];
    chk.eq([m.a.target, m.b.target, m.a.advantage, m.b.advantage], [ta, tb, Math.max(ta, tb) - ta, Math.max(ta, tb) - tb], `B · distancias y ventaja de la partida ${m.id}`);
  }
  // La ventaja decidió partidas, pero en la tabla solo cuentan las carambolas reales
  const decided = d.phases.flatMap((p) => p.matches).filter((m) => {
    if (m.status !== 'FINALIZADA' || m.result.outcome !== 'NORMAL' || !m.result.winnerSide) return false;
    const [w, l] = m.result.winnerSide === 'A' ? [m.result.caromsA!, m.result.caromsB!] : [m.result.caromsB!, m.result.caromsA!];
    return w < l;
  });
  chk.ok(decided.length >= 4, `B · partidas decididas por la ventaja (${decided.length})`);
  chk.ok(d.phases[0].matches.some((m) => m.a.advantage > 0 || m.b.advantage > 0), 'B · hay ventajas por hándicap');
  // Perfil: las carambolas del torneo son las reales (suma de las partidas normales)
  for (const e of d.enrollments.slice(0, 16)) {
    const real = d.phases.flatMap((p) => p.matches).filter((m) => m.status === 'FINALIZADA' && m.result.outcome === 'NORMAL').reduce((sum, m) => {
      if (m.a.player?.id === e.player.id) return sum + (m.result.caromsA ?? 0);
      if (m.b.player?.id === e.player.id) return sum + (m.result.caromsB ?? 0);
      return sum;
    }, 0);
    const s = await c.stats.playerStats(e.player.id);
    chk.eq(s.tournaments.find((t) => t.id === id)?.stats.caroms, real, `B · carambolas reales en el perfil de ${e.player.name}`);
  }
  chk.eq(d.phases[1].matches.filter((m) => m.round === 1 && m.status === 'FINALIZADA').length, 4, 'B · cuartos jugados');
  return { decided: decided.length };
}

async function verifyC(c: Ctx, chk: Checker, id: number) {
  const d = await c.tournaments.findAdmin(id);
  chk.eq(d.status, 'PROGRAMADO', 'C · programado');
  chk.eq(d.shifts.length, 3, 'C · 3 turnos');
  chk.ok(d.shifts.every((s) => s.groupsDrawnAt === null), 'C · ningún turno sorteado');
  chk.ok(d.enrollments.every((e) => e.shiftId !== null), 'C · todos con turno');
  chk.ok(d.enrollments.every((e) => e.category === null && e.targetPoints === null), 'C · sin hándicap: sin categoría ni distancia propia');
  chk.ok(d.hasFixture && d.phases[0].groups.length === 0, 'C · fases creadas, sin grupos');
  chk.ok(d.allowedActions.drawShift, 'C · se puede sortear');
  chk.ok(d.allowedActions.checkIn, 'C · se puede hacer check-in');
  const first = d.shifts[0];
  chk.eq(first.checkIn, { present: 10, absent: 2, pending: 2 }, 'C · check-in del primer turno a medias');
  chk.ok(d.shifts.slice(1).every((s) => s.checkIn.present + s.checkIn.absent === 0), 'C · los otros turnos sin check-in');
  chk.eq(first.checkInClosedAt, null, 'C · check-in del primer turno abierto');
  const logs = await c.prisma.enrollmentLog.count({ where: { tournamentId: id, action: 'CHECK_IN' } });
  chk.eq(logs, 12, 'C · auditoría de cada check-in');
  // Ausente antes del sorteo: sin grupo, pero su posición dice "No se presentó"
  const absent = await c.prisma.tournamentPlayer.findMany({ where: { tournamentId: id, checkInStatus: 'AUSENTE' }, select: { placement: true } });
  chk.ok(absent.every((p) => (p.placement as { kind?: string } | null)?.kind === 'NO_SE_PRESENTO'), 'C · ausentes: "No se presentó"');
}

async function verify(c: Ctx) {
  const chk = new Checker();
  const find = (name: string) => c.prisma.tournament.findFirst({ where: { name }, select: { id: true } });
  const [a, b, cc] = [await find(NAME_A), await find(NAME_B), await find(NAME_C)];
  if (!a || !b || !cc) throw new Error('Faltan los torneos de prueba: ejecuta npm run db:seed:demo-grande');
  // Todos los jugadores de prueba tienen la categoría prevista en su ficha
  const expected = new Map(demoPlayers().map((p) => [normalizeText(p.name), p.category]));
  const stored = await c.prisma.player.findMany({ where: { nameNormalized: { in: [...expected.keys()] } }, select: { nameNormalized: true, category: true } });
  chk.eq(stored.length, expected.size, 'jugadores de prueba');
  chk.eq(stored.filter((p) => p.category !== expected.get(p.nameNormalized)).length, 0, 'categoría en la ficha de cada jugador');
  const ra = await verifyA(c, chk, a.id);
  const rb = await verifyB(c, chk, b.id);
  await verifyC(c, chk, cc.id);
  log(`\nVerificación: ${chk.passed} comprobaciones correctas, ${chk.failures.length} fallas.`);
  log(`  A: ${ra.groups} grupos, ${ra.q} clasificados → cuadro de ${ra.adj.bracketSize}: ${ra.adj.direct} directos a ronda de ${ra.adj.nextRound}, ${ra.adj.adjustmentPlayers} juegan ${ra.adj.adjustmentMatches} partidas de ajuste.`);
  log(`  B: ${rb.decided} partidas decididas por la ventaja del hándicap.`);
  for (const f of chk.failures.slice(0, 40)) log(`  ✘ ${f}`);
  return chk.failures.length === 0;
}

// ─────────────────────────── Main ───────────────────────────

async function main() {
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  try {
    const prisma = app.get(PrismaService);
    const email = process.env.SUPER_ADMIN_EMAIL?.trim().toLowerCase();
    const admin = await prisma.user.findFirst({ where: { email, role: 'SUPER_ADMIN' } });
    if (!admin) throw new Error('No existe el SUPER_ADMIN del .env: ejecuta npm run db:seed primero.');
    const c: Ctx = {
      prisma,
      tournaments: app.get(TournamentsService),
      shifts: app.get(ShiftsService),
      checkIn: app.get(CheckInService),
      matches: app.get(MatchesService),
      players: app.get(PlayersService),
      stats: app.get(StatsService),
      user: { id: admin.id, email: admin.email, role: admin.role, mustChangePassword: false, playerId: null } as AuthUser,
    };
    if (!ONLY_VERIFY) {
      await cleanPrevious(c);
      const { ids, credentials } = await createPlayers(c);
      await seedTournamentA(c, ids);
      await seedTournamentB(c, ids);
      await seedTournamentC(c, ids);
      if (credentials.length) log('\nCuentas PLAYER nuevas (contraseña temporal; se pide cambiarla al entrar):');
      for (const cr of credentials) log(`  ${cr.email.padEnd(34)} ${cr.password}   ${cr.name}`);
    }
    const ok = await verify(c);
    process.exitCode = ok ? 0 : 1;
  } finally {
    await app.close();
  }
}

main().catch((e) => {
  console.error('❌', e instanceof Error ? e.message : e);
  if (e && typeof e === 'object' && 'response' in e) console.error(JSON.stringify((e as { response: unknown }).response));
  process.exitCode = 1;
});
