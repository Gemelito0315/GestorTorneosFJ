/**
 * Jugadores DE PRUEBA para desarrollo: 6 jugadores en 4 ciudades, 3 con cuenta y 3 sin cuenta.
 * Ejecutar con:  npm run db:seed:demo
 *
 * - No duplica: si un jugador con el mismo nombre ya existe, lo salta.
 * - Las contraseñas temporales se muestran UNA sola vez en la consola.
 * - ⚠️ No ejecutar en producción.
 */
import { config } from 'dotenv';
import { PrismaPg } from '@prisma/adapter-pg';
import bcrypt from 'bcryptjs';
import { PrismaClient, Role } from '../src/generated/prisma/client.js';
import { BCRYPT_ROUNDS, generateTemporaryPassword } from '../src/common/utils/password.js';
import { normalizeText } from '../src/common/utils/text.js';

config({ path: ['.env', '../.env'], quiet: true });

if (process.env.NODE_ENV === 'production') {
  console.error('❌ seed-demo no se ejecuta en producción.');
  process.exit(1);
}

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
});

const DEMO_PLAYERS: { name: string; city: string; email?: string }[] = [
  { name: 'José Pérez', city: 'Bogotá', email: 'jose.perez@example.com' },
  { name: 'Martín Gómez', city: 'Medellín', email: 'martin.gomez@example.com' },
  { name: 'Andrés Núñez', city: 'Cali', email: 'andres.nunez@example.com' },
  { name: 'Camilo Rodríguez', city: 'Bogotá' },
  { name: 'Sofía Hernández', city: 'Barranquilla' },
  { name: 'Óscar Muñoz', city: 'Medellín' },
];

async function main() {
  const credentials: { name: string; email: string; password: string }[] = [];

  for (const demo of DEMO_PLAYERS) {
    const exists = await prisma.player.findFirst({
      where: { nameNormalized: normalizeText(demo.name) },
      select: { id: true },
    });
    if (exists) {
      console.log(`↷ ${demo.name} ya existe (id ${exists.id}), se omite.`);
      continue;
    }

    let user;
    if (demo.email) {
      const password = generateTemporaryPassword();
      user = {
        create: {
          email: demo.email,
          role: Role.PLAYER,
          passwordHash: await bcrypt.hash(password, BCRYPT_ROUNDS),
          mustChangePassword: true,
        },
      };
      credentials.push({ name: demo.name, email: demo.email, password });
    }

    const player = await prisma.player.create({
      data: {
        name: demo.name,
        nameNormalized: normalizeText(demo.name),
        city: demo.city,
        cityNormalized: normalizeText(demo.city),
        ...(user ? { user } : {}),
      },
    });
    console.log(`✅ ${player.name} (${player.city})${demo.email ? ' + cuenta' : ' – sin cuenta'}`);
  }

  if (credentials.length) {
    console.log('\n🔑 Contraseñas temporales (se muestran UNA sola vez; deberán cambiarse al ingresar):');
    console.table(credentials);
  }
}

try {
  await main();
} catch (error) {
  console.error('❌ Error en seed-demo:', error);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
