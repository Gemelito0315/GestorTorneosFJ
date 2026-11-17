/**
 * Calcula la posición final (TournamentPlayer.placement) de los torneos que ya tenían fixture antes
 * de que existiera esa columna. Corre la MISMA syncTournament() que después de cada resultado,
 * dentro de una transacción y con el torneo bloqueado. Si un torneo tiene un conflicto (no debería),
 * se informa y se sigue con los demás.
 * Idempotente y seguro en producción: solo escribe lo que cambió.
 *   npm run db:backfill-placements
 */
import { config as loadEnv } from 'dotenv';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { lockTournament, syncTournament } from '../src/tournaments/tournament-sync.js';

loadEnv({ path: ['.env', '../.env'], quiet: true });

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });

async function main() {
  const tournaments = await prisma.tournament.findMany({
    where: { fixtureGeneratedAt: { not: null } },
    select: { id: true, name: true },
    orderBy: { id: 'asc' },
  });
  let ok = 0;
  for (const t of tournaments) {
    const conflicts = await prisma.$transaction(
      async (tx) => {
        await lockTournament(tx, t.id);
        const result = await syncTournament(tx, t.id);
        if (result.conflicts.length) throw Object.assign(new Error('conflict'), { conflicts: result.conflicts });
        return 0;
      },
      { timeout: 60_000 },
    ).catch((e: { conflicts?: unknown[] }) => {
      if (!e.conflicts) throw e;
      return e.conflicts.length;
    });
    if (conflicts) {
      console.warn(`⚠️  ${t.name} (#${t.id}): ${conflicts} conflicto(s); no se cambió nada.`);
    } else {
      ok++;
      console.log(`✔ ${t.name} (#${t.id})`);
    }
  }
  console.log(`\nPosiciones finales calculadas en ${ok} de ${tournaments.length} torneos con fixture.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
