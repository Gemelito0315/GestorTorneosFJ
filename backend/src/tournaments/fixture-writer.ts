/**
 * Guarda un FixturePlan en la base de datos (fases, grupos, partidas y MatchSlots).
 * Sin NestJS: lo usan TournamentsService y los seeds. Debe llamarse dentro de una transacción.
 */
import { Prisma } from '../generated/prisma/client.js';
import type { FixturePlan, GroupPlan, MatchPlan, PhasePlan, SlotPlan } from './engine/build-fixture.js';

type Tx = Prisma.TransactionClient;

/**
 * Sin fixture no hay posición final (la vuelve a calcular syncTournament) ni grupos sorteados: los
 * grupos de los turnos se borran con las fases, así que los turnos quedan sin sortear.
 */
async function clearPlacements(tx: Tx, tournamentId: number): Promise<void> {
  await tx.tournamentPlayer.updateMany({ where: { tournamentId }, data: { placement: Prisma.DbNull, placementRank: null } });
  await tx.tournamentShift.updateMany({ where: { tournamentId }, data: { groupsDrawnAt: null } });
}

/** Borra el fixture actual (en cascada: grupos, partidas y slots). */
export async function deleteFixture(tx: Tx, tournamentId: number): Promise<void> {
  await tx.phase.deleteMany({ where: { tournamentId } });
  await clearPlacements(tx, tournamentId);
  await tx.tournament.update({ where: { id: tournamentId }, data: { fixtureGeneratedAt: null } });
}

/** Reemplaza el fixture del torneo por `plan`. */
export async function writeFixture(tx: Tx, tournamentId: number, plan: FixturePlan): Promise<void> {
  await tx.phase.deleteMany({ where: { tournamentId } });
  await clearPlacements(tx, tournamentId);

  const phaseIds = new Map<number, number>(); // índice de fase → id
  const groupIds = new Map<string, number>(); // "fase:grupo" → id
  const matchIds = new Map<string, number>(); // clave de partida → id

  for (const phase of plan.phases) {
    const created = await tx.phase.create({
      data: {
        tournamentId,
        order: phase.order,
        name: phase.name,
        type: phase.type,
        settings: phase.settings as unknown as Prisma.InputJsonValue,
      },
      select: { id: true },
    });
    phaseIds.set(phase.index, created.id);

    for (const group of phase.groups) {
      groupIds.set(`${phase.index}:${group.key}`, await createGroup(tx, created.id, group));
    }

    await createMatches(tx, created.id, phase.index, phase.matches, { phaseIds, groupIds, matchIds });
  }

  await tx.tournament.update({ where: { id: tournamentId }, data: { fixtureGeneratedAt: new Date() } });
}

/** Datos extra del grupo de un turno: turno, número global y mesa. */
export interface GroupExtra {
  shiftId: number;
  number: number;
  venueName: string | null;
  tableNumber: number | null;
}

export async function createGroup(tx: Tx, phaseId: number, group: GroupPlan, extra?: GroupExtra): Promise<number> {
  const { id } = await tx.group.create({ data: { phaseId, name: group.name, ...extra }, select: { id: true } });
  await tx.groupPlayer.createMany({
    data: group.members.map((m) => ({ groupId: id, tournamentPlayerId: m.tournamentPlayerId })),
  });
  return id;
}

export interface IdMaps {
  phaseIds: Map<number, number>;
  groupIds: Map<string, number>;
  matchIds: Map<string, number>;
}

/**
 * Crea las partidas de una fase y sus slots. Las partidas vienen ordenadas por ronda,
 * así que cuando un slot apunta a "Ganador P3", P3 ya existe.
 */
export async function createMatches(
  tx: Tx,
  phaseId: number,
  phaseIndex: number,
  matches: readonly MatchPlan[],
  maps: IdMaps,
): Promise<void> {
  if (!matches.length) return;
  const created = await tx.match.createManyAndReturn({
    data: matches.map((m) => ({
      phaseId,
      groupId: m.groupKey ? maps.groupIds.get(`${phaseIndex}:${m.groupKey}`) : null,
      order: m.order,
      round: m.round,
      roundName: m.roundName,
      leg: m.leg,
      playerAId: m.a.source.type === 'PLAYER' ? m.a.source.entrant.playerId : null,
      playerBId: m.b.source.type === 'PLAYER' ? m.b.source.entrant.playerId : null,
    })),
    select: { id: true, order: true },
  });
  const idByOrder = new Map(created.map((c) => [c.order, c.id]));
  for (const m of matches) maps.matchIds.set(m.key, idByOrder.get(m.order)!);

  await tx.matchSlot.createMany({
    data: matches.flatMap((m) => [
      slotData(maps.matchIds.get(m.key)!, 'A', m.a, maps),
      slotData(maps.matchIds.get(m.key)!, 'B', m.b, maps),
    ]),
  });
}

function slotData(matchId: number, side: 'A' | 'B', slot: SlotPlan, maps: IdMaps): Prisma.MatchSlotCreateManyInput {
  const s = slot.source;
  const base = { matchId, side, sourceType: s.type, label: slot.label };
  switch (s.type) {
    case 'PLAYER':
      return base;
    case 'GROUP_POSITION':
      return { ...base, sourceGroupId: maps.groupIds.get(`${s.phaseIndex}:${s.groupKey}`), position: s.position };
    case 'STANDING':
      return { ...base, sourcePhaseId: maps.phaseIds.get(s.phaseIndex), position: s.position };
    case 'QUALIFIER':
      return { ...base, sourcePhaseId: maps.phaseIds.get(s.phaseIndex), rank: s.rank };
    case 'MATCH_WINNER':
    case 'MATCH_LOSER':
      return { ...base, sourceMatchId: maps.matchIds.get(s.matchKey) };
  }
}

/** Turnos empezados: con alguna partida EN_JUEGO o terminada a mano (como el inicio de una fase). */
export async function startedShifts(
  tx: Tx,
  phaseId: number,
  groups: readonly { id: number; shiftId: number | null }[],
): Promise<Set<number>> {
  const played = await tx.match.findMany({
    where: { phaseId, OR: [{ status: 'EN_JUEGO' }, { status: 'FINALIZADA', isAutomatic: false }] },
    select: { groupId: true },
  });
  const shiftOfGroup = new Map(groups.map((g) => [g.id, g.shiftId]));
  return new Set(played.map((m) => shiftOfGroup.get(m.groupId ?? -1)).filter((s): s is number => s !== null && s !== undefined));
}

/** P1, P2… de la fase de grupos (la primera fase): por turno (hora), jornada y número de grupo. */
export async function renumberGroupPhaseMatches(tx: Tx, tournamentId: number): Promise<void> {
  await tx.$executeRaw`
    UPDATE matches m SET "order" = r.rn
    FROM (
      SELECT m2.id, ROW_NUMBER() OVER (
        ORDER BY s."startsAt" NULLS LAST, s.id, m2.round, g.number, m2."order", m2.id
      ) AS rn
      FROM matches m2
      JOIN phases p ON p.id = m2."phaseId"
      JOIN groups g ON g.id = m2."groupId"
      LEFT JOIN tournament_shifts s ON s.id = g."shiftId"
      WHERE p."tournamentId" = ${tournamentId} AND p."order" = 1
    ) r
    WHERE m.id = r.id`;
}

/**
 * Rehace SOLO las partidas de una fase (p. ej. "Generar cuadro" de una eliminación con los que
 * clasifiquen): borra sus partidas (en cascada: slots y registros) y crea las del plan nuevo.
 * `phaseIds` traduce índices de fase a ids, para los slots "Clasificado nº k" de la fase anterior.
 * Quien llama debe sincronizar después (syncTournament) para resolver jugadores y posiciones.
 */
export async function replacePhaseMatches(
  tx: Tx,
  phaseId: number,
  plan: PhasePlan,
  phaseIds: Map<number, number>,
): Promise<void> {
  await tx.match.deleteMany({ where: { phaseId } });
  await tx.phase.update({
    where: { id: phaseId },
    data: { settings: plan.settings as unknown as Prisma.InputJsonValue },
  });
  await createMatches(tx, phaseId, plan.index, plan.matches, { phaseIds, groupIds: new Map(), matchIds: new Map() });
}
