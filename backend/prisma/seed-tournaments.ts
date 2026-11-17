/**
 * Torneos DE DEMOSTRACIÓN (desarrollo):
 *  1. "Copa Demo – Grupos + Eliminación": 16 jugadores, 4 grupos de 4, clasifican 2 (cruce 1A-2B),
 *     cuartos, semifinal y final. Queda EN_CURSO.
 *  2. "Relámpago Demo – Eliminación directa": 6 jugadores sembrados (byes para 1º y 2º). Queda PROGRAMADO.
 * Crea los jugadores de prueba que falten. No duplica si se ejecuta otra vez.
 * Ejecutar con:  npm run db:seed:tournaments      ⚠️ No usar en producción.
 */
import { config as loadEnv } from 'dotenv';
import { PrismaPg } from '@prisma/adapter-pg';
import { type Prisma, PrismaClient } from '../src/generated/prisma/client.js';
import { normalizeText } from '../src/common/utils/text.js';
import { buildFixture } from '../src/tournaments/engine/build-fixture.js';
import type { TournamentConfig } from '../src/tournaments/engine/config.types.js';
import { TOURNAMENT_TEMPLATES } from '../src/tournaments/engine/templates.js';
import { writeFixture } from '../src/tournaments/fixture-writer.js';

loadEnv({ path: ['.env', '../.env'], quiet: true });
if (process.env.NODE_ENV === 'production') {
  console.error('❌ seed-tournaments no se ejecuta en producción.');
  process.exit(1);
}

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });

/** Jugadores de prueba (los 6 primeros coinciden con seed-demo). */
const DEMO_PLAYERS = [
  ['José Pérez', 'Bogotá'],
  ['Martín Gómez', 'Medellín'],
  ['Andrés Núñez', 'Cali'],
  ['Camilo Rodríguez', 'Bogotá'],
  ['Sofía Hernández', 'Barranquilla'],
  ['Óscar Muñoz', 'Medellín'],
  ['Valentina Ríos', 'Pereira'],
  ['Julián Castaño', 'Manizales'],
  ['Daniela Ospina', 'Bogotá'],
  ['Héctor Jaramillo', 'Medellín'],
  ['Luisa Fernández', 'Cali'],
  ['Ramón Ibáñez', 'Bucaramanga'],
  ['Natalia Suárez', 'Cartagena'],
  ['Ángel Morales', 'Bogotá'],
  ['Paula Quintero', 'Pereira'],
  ['Iván Salcedo', 'Barranquilla'],
] as const;

async function ensurePlayers(): Promise<number[]> {
  const ids: number[] = [];
  for (const [name, city] of DEMO_PLAYERS) {
    const existing = await prisma.player.findFirst({ where: { nameNormalized: normalizeText(name) }, select: { id: true } });
    if (existing) {
      ids.push(existing.id);
      continue;
    }
    const created = await prisma.player.create({
      data: { name, nameNormalized: normalizeText(name), city, cityNormalized: normalizeText(city) },
      select: { id: true },
    });
    console.log(`✅ Jugador de prueba creado: ${name} (${city})`);
    ids.push(created.id);
  }
  return ids;
}

async function createTournament(options: {
  name: string;
  description: string;
  venue: string;
  startDate: string;
  endDate: string;
  config: TournamentConfig;
  playerIds: number[];
  /** Siembra para los primeros N jugadores de la lista. */
  seeded: number;
  status: 'PROGRAMADO' | 'EN_CURSO';
}) {
  const exists = await prisma.tournament.findFirst({ where: { name: options.name }, select: { id: true } });
  if (exists) {
    console.log(`↷ "${options.name}" ya existe (id ${exists.id}), se omite.`);
    return;
  }
  const superAdmin = await prisma.user.findFirst({ where: { role: 'SUPER_ADMIN' }, select: { id: true } });

  const tournament = await prisma.tournament.create({
    data: {
      name: options.name,
      description: options.description,
      venue: options.venue,
      startDate: new Date(`${options.startDate}T00:00:00Z`),
      endDate: new Date(`${options.endDate}T00:00:00Z`),
      config: options.config as unknown as Prisma.InputJsonValue,
      createdById: superAdmin?.id ?? null,
      players: {
        create: options.playerIds.map((playerId, i) => ({ playerId, seed: i < options.seeded ? i + 1 : null })),
      },
    },
    include: { players: { include: { player: { select: { name: true } } } } },
  });

  const plan = buildFixture(
    options.config,
    tournament.players.map((tp) => ({ tournamentPlayerId: tp.id, playerId: tp.playerId, name: tp.player.name, seed: tp.seed })),
  );
  await prisma.$transaction(async (tx) => {
    await writeFixture(tx, tournament.id, plan);
    await tx.tournament.update({ where: { id: tournament.id }, data: { status: options.status } });
  });
  const matches = plan.phases.reduce((n, p) => n + p.matches.length, 0);
  console.log(`🏆 "${options.name}" (id ${tournament.id}) · ${options.playerIds.length} jugadores · ${matches} partidas · ${options.status}`);
}

const template = (id: string) => structuredClone(TOURNAMENT_TEMPLATES.find((t) => t.id === id)!.config);
const isoDate = (offsetDays: number) => new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);

try {
  const ids = await ensurePlayers();

  await createTournament({
    name: 'Copa Demo – Grupos + Eliminación',
    description: 'Torneo de demostración: 4 grupos de 4, clasifican 2 por grupo a cuartos de final (cruce 1A-2B).',
    venue: 'Club Demo de Billar',
    startDate: isoDate(-2),
    endDate: isoDate(5),
    config: template('grupos-eliminacion'),
    playerIds: ids.slice(0, 16),
    seeded: 4,
    status: 'EN_CURSO',
  });

  await createTournament({
    name: 'Relámpago Demo – Eliminación directa',
    description: 'Torneo de demostración: eliminación directa con 6 jugadores; los 2 mejores sembrados pasan directo a semifinales.',
    venue: 'Academia Tres Bandas',
    startDate: isoDate(14),
    endDate: isoDate(14),
    config: template('eliminacion-directa'),
    playerIds: ids.slice(0, 6),
    seeded: 6,
    status: 'PROGRAMADO',
  });
} catch (error) {
  console.error('❌ Error en seed-tournaments:', error);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
