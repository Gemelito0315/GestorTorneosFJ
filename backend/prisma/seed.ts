/**
 * Seed: crea el usuario SUPER_ADMIN inicial a partir de variables de entorno.
 * Ejecutar con:  npx prisma db seed   (o: npm run db:seed)
 *
 * Es idempotente: si el usuario ya existe, no lo duplica ni cambia su contraseña.
 */
import { config } from 'dotenv';
import { PrismaPg } from '@prisma/adapter-pg';
import bcrypt from 'bcryptjs';
import { PrismaClient, Role } from '../src/generated/prisma/client.js';

config({ path: ['.env', '../.env'], quiet: true });

function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Falta la variable de entorno ${name} en el .env`);
  return value;
}

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: requireEnv('DATABASE_URL') }),
});

async function main() {
  const email = requireEnv('SUPER_ADMIN_EMAIL').toLowerCase();
  const password = requireEnv('SUPER_ADMIN_PASSWORD');

  if (password.length < 12) {
    throw new Error('SUPER_ADMIN_PASSWORD debe tener al menos 12 caracteres');
  }

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    console.log(`ℹ️  El SUPER_ADMIN ${email} ya existe (id ${existing.id}). No se modificó.`);
    return;
  }

  const user = await prisma.user.create({
    data: {
      email,
      passwordHash: await bcrypt.hash(password, 12),
      role: Role.SUPER_ADMIN,
      mustChangePassword: false,
    },
  });
  console.log(`✅ SUPER_ADMIN creado: ${user.email} (id ${user.id})`);
}

try {
  await main();
} catch (error) {
  console.error('❌ Error en el seed:', error);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
