/**
 * La ÚNICA definición de "qué partidas cuentan y cómo" para las estadísticas. Todas las consultas
 * del módulo (perfil, historial, cara a cara, ranking) parten de esta subconsulta, así los números
 * no pueden diferir entre pantallas, y replica la regla de computeStats() de las tablas de posiciones
 * (tournaments/engine/standings.ts):
 *
 *  - Una fila por jugador y partida ("desde el punto de vista" de ese jugador).
 *  - Cuentan las partidas FINALIZADAS con los dos jugadores conocidos, de torneos públicos
 *    (no BORRADOR). Las EN_JUEGO no cuentan.
 *  - result: G (ganó) · E (empate = NORMAL sin ganador) · P (cualquier otro caso, incluido un
 *    W.O./retiro sin ganador), igual que la tabla.
 *  - withStats: solo NORMAL con carambolas y entradas PROPIAS (> 0) cargadas. W.O. y retiros cuentan
 *    para PJ/PG/PP pero NO para carambolas, entradas, promedio ni mayor serie.
 *  - innings son las entradas de ESE jugador (sin contrasalida la amarilla puede tener una menos);
 *    highRunInning = entrada en que hizo su mayor serie.
 *  - caromsA/B son carambolas REALES (la ventaja del hándicap nunca se guarda) y los tiros de
 *    desempate (tiebreakA/B) van aparte: nunca se suman.
 *
 * Eficiencia: con `playerId` se filtra primero por los índices de playerAId / playerBId.
 */
import { Prisma } from '../generated/prisma/client.js';

export interface MatchRowFilter {
  /** Solo las filas de este jugador. */
  playerId?: number;
  /** Solo partidas contra este rival. */
  opponentId?: number;
  tournamentId?: number;
}

export function playerMatchRows(f: MatchRowFilter = {}): Prisma.Sql {
  const conditions: Prisma.Sql[] = [
    Prisma.sql`m.status = 'FINALIZADA'`,
    Prisma.sql`t.status IN ('PROGRAMADO', 'EN_CURSO', 'FINALIZADO')`,
    Prisma.sql`m."playerAId" IS NOT NULL AND m."playerBId" IS NOT NULL`,
  ];
  if (f.playerId !== undefined) {
    conditions.push(Prisma.sql`(m."playerAId" = ${f.playerId} OR m."playerBId" = ${f.playerId})`);
    conditions.push(Prisma.sql`s."playerId" = ${f.playerId}`);
  }
  if (f.opponentId !== undefined) conditions.push(Prisma.sql`s."opponentId" = ${f.opponentId}`);
  if (f.tournamentId !== undefined) conditions.push(Prisma.sql`ph."tournamentId" = ${f.tournamentId}`);

  return Prisma.sql`
    SELECT
      m.id AS "matchId",
      ph."tournamentId",
      m."phaseId",
      m."groupId",
      m."roundName",
      m."playedAt",
      s.side,
      s."playerId",
      s."opponentId",
      m.outcome::text AS outcome,
      m."outcomeNote",
      m."winnerId",
      (m.outcome = 'NORMAL' AND m."caromsA" IS NOT NULL AND m."caromsB" IS NOT NULL AND s.innings IS NOT NULL AND s.innings > 0) AS "withStats",
      CASE
        WHEN m."winnerId" = s."playerId" THEN 'G'
        WHEN m."winnerId" IS NULL AND m.outcome = 'NORMAL' THEN 'E'
        ELSE 'P'
      END AS result,
      s."caromsFor",
      s."caromsAgainst",
      s.innings,
      s."highRun",
      s."highRunInning",
      s."tiebreakFor",
      s."tiebreakAgainst"
    FROM matches m
    JOIN phases ph ON ph.id = m."phaseId"
    JOIN tournaments t ON t.id = ph."tournamentId"
    CROSS JOIN LATERAL (VALUES
      ('A', m."playerAId", m."playerBId", m."caromsA", m."caromsB", m."inningsA", m."highRunA", m."highRunInningA", m."tiebreakA", m."tiebreakB"),
      ('B', m."playerBId", m."playerAId", m."caromsB", m."caromsA", m."inningsB", m."highRunB", m."highRunInningB", m."tiebreakB", m."tiebreakA")
    ) AS s(side, "playerId", "opponentId", "caromsFor", "caromsAgainst", innings, "highRun", "highRunInning", "tiebreakFor", "tiebreakAgainst")
    WHERE ${Prisma.join(conditions, ' AND ')}
  `;
}

/** Orden del "mejor promedio particular": promedio exacto, luego más carambolas, luego la más reciente. */
export const BEST_MATCH_ORDER = Prisma.sql`pm."caromsFor"::numeric / pm.innings DESC, pm."caromsFor" DESC, pm."playedAt" DESC NULLS LAST, pm."matchId" DESC`;

/**
 * Orden de la "mayor serie": la serie, luego la PRIMERA vez que la hizo (fecha y, si coincide, id).
 * Es la misma regla que computeStats() de las tablas (ENT. SERIE) y compareHighRun().
 */
export const HIGH_RUN_ORDER = Prisma.sql`pm."highRun" DESC, pm."playedAt" ASC NULLS LAST, pm."matchId" ASC`;

/** Un dato (entrada, fecha o id) de la partida donde hizo su mayor serie por primera vez (null si su serie es 0). */
const HIGH_RUN_FIRST = (column: 'highRunInning' | 'playedAt' | 'matchId') =>
  Prisma.sql`(array_agg(pm.${Prisma.raw(`"${column}"`)} ORDER BY ${HIGH_RUN_ORDER}) FILTER (WHERE pm."withStats" AND pm."highRun" > 0))[1]`;

/**
 * Agregados de PJ/PG/PE/PP y números (usar sobre `pm`, la subconsulta de arriba). highRunAt y
 * highRunMatchId solo sirven para combinar fases en sumTotals() (no salen en la API).
 */
export const AGGREGATE_COLUMNS = Prisma.sql`
  count(*)::int AS played,
  (count(*) FILTER (WHERE pm.result = 'G'))::int AS won,
  (count(*) FILTER (WHERE pm.result = 'E'))::int AS drawn,
  (count(*) FILTER (WHERE pm.result = 'P'))::int AS lost,
  (count(*) FILTER (WHERE pm."withStats"))::int AS "playedWithStats",
  (coalesce(sum(pm."caromsFor") FILTER (WHERE pm."withStats"), 0))::int AS caroms,
  (coalesce(sum(pm."caromsAgainst") FILTER (WHERE pm."withStats"), 0))::int AS "caromsAgainst",
  (coalesce(sum(pm.innings) FILTER (WHERE pm."withStats"), 0))::int AS innings,
  (coalesce(max(pm."highRun") FILTER (WHERE pm."withStats"), 0))::int AS "highRun",
  ${HIGH_RUN_FIRST('highRunInning')}::int AS "highRunInning",
  ${HIGH_RUN_FIRST('playedAt')} AS "highRunAt",
  ${HIGH_RUN_FIRST('matchId')}::int AS "highRunMatchId",
  (coalesce(round(max(pm."caromsFor"::numeric / pm.innings) FILTER (WHERE pm."withStats"), 3), 0))::float8 AS "bestMatchAverage"
`;
