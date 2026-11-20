import { ConflictException } from '@nestjs/common';
import { Role } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { ImageService } from '../storage/image.service.js';
import type { StorageService } from '../storage/storage.service.js';
import type { UsersService } from '../users/users.service.js';
import { PUBLIC_PLAYER_SELECT, PlayersService, buildPlayerWhere } from './players.service.js';

function adminRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    name: 'José Pérez',
    city: 'Bogotá',
    photoKey: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    user: null,
    ...overrides,
  };
}

describe('PlayersService', () => {
  const prisma = {
    player: {
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      findUnique: vi.fn(),
      findUniqueOrThrow: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
      groupBy: vi.fn(),
    },
    user: { create: vi.fn(), update: vi.fn() },
    $transaction: vi.fn((ops: Promise<unknown>[]) => Promise.all(ops)),
  };
  const storage = {
    save: vi.fn().mockResolvedValue('players/nueva.webp'),
    delete: vi.fn(),
    publicUrl: (key: string) => `http://cdn.test/${key}`,
  };
  const images = { processAvatar: vi.fn().mockResolvedValue({ data: Buffer.from('x'), extension: 'webp', contentType: 'image/webp' }) };
  const users = {
    emailExists: vi.fn().mockResolvedValue(false),
    emailInUseError: () => new ConflictException({ code: 'EMAIL_IN_USE', message: 'x' }),
    temporaryCredentials: vi.fn().mockResolvedValue({ temporaryPassword: 'Temporal12345', passwordHash: 'hash' }),
    issueTemporaryPassword: vi.fn(),
  };

  let service: PlayersService;
  beforeEach(() => {
    vi.clearAllMocks();
    prisma.player.groupBy.mockResolvedValue([]); // ninguna ciudad existente por defecto
    users.emailExists.mockResolvedValue(false);
    service = new PlayersService(
      prisma as unknown as PrismaService,
      storage as unknown as StorageService,
      images as unknown as ImageService,
      users as unknown as UsersService,
    );
  });

  describe('create', () => {
    it('SIN email: crea solo el jugador (sin cuenta ni contraseña)', async () => {
      prisma.player.create.mockResolvedValue(adminRow());
      const result = await service.create({ name: '  José   Pérez ', city: 'Bogotá' });

      const { data } = prisma.player.create.mock.calls[0][0];
      expect(data).toMatchObject({
        name: 'José Pérez',
        nameNormalized: 'jose perez',
        city: 'Bogotá',
        cityNormalized: 'bogota',
        photoKey: null,
      });
      expect(data.user).toBeUndefined();
      expect(result.temporaryPassword).toBeUndefined();
      expect(result.player.account).toBeNull();
    });

    it('CON email: crea también el usuario PLAYER con contraseña temporal y mustChangePassword', async () => {
      prisma.player.create.mockResolvedValue(
        adminRow({ user: { id: 9, email: 'jose@example.com', isActive: true, mustChangePassword: true } }),
      );
      const result = await service.create({ name: 'José', city: 'Bogotá', email: 'Jose@Example.com' });

      const { data } = prisma.player.create.mock.calls[0][0];
      expect(data.user.create).toEqual({
        email: 'jose@example.com',
        role: Role.PLAYER,
        passwordHash: 'hash',
        mustChangePassword: true,
      });
      expect(result.temporaryPassword).toBe('Temporal12345');
      expect(result.player.account).toMatchObject({ email: 'jose@example.com', mustChangePassword: true });
    });

    it('rechaza un email que ya existe, sin crear nada', async () => {
      users.emailExists.mockResolvedValue(true);
      await expect(
        service.create({ name: 'José', city: 'Bogotá', email: 'ya@existe.com' }),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(prisma.player.create).not.toHaveBeenCalled();
    });

    it('unifica la ciudad con la ortografía existente ("bogota" → "Bogotá")', async () => {
      prisma.player.groupBy.mockResolvedValue([{ city: 'Bogotá', _count: { city: 3 } }]);
      prisma.player.create.mockResolvedValue(adminRow());
      await service.create({ name: 'Ana', city: 'bogota' });

      expect(prisma.player.groupBy).toHaveBeenCalledWith(
        expect.objectContaining({ where: { cityNormalized: 'bogota' } }),
      );
      expect(prisma.player.create.mock.calls[0][0].data.city).toBe('Bogotá');
    });

    it('si falla la base de datos, borra la foto ya subida', async () => {
      prisma.player.create.mockRejectedValue(new Error('db caída'));
      await expect(
        service.create({ name: 'Ana', city: 'Cali' }, { buffer: Buffer.from('img') } as Express.Multer.File),
      ).rejects.toThrow('db caída');
      expect(storage.delete).toHaveBeenCalledWith('players/nueva.webp');
    });
  });

  describe('update', () => {
    it('al cambiar la foto borra la anterior (después de guardar)', async () => {
      prisma.player.findUnique.mockResolvedValue({ photoKey: 'players/vieja.webp' });
      prisma.player.update.mockResolvedValue(adminRow({ photoKey: 'players/nueva.webp' }));

      const result = await service.update(1, {}, { buffer: Buffer.from('img') } as Express.Multer.File);
      expect(storage.delete).toHaveBeenCalledWith('players/vieja.webp');
      expect(result.photoUrl).toBe('http://cdn.test/players/nueva.webp');
    });

    it('removePhoto quita la foto y borra el archivo', async () => {
      prisma.player.findUnique.mockResolvedValue({ photoKey: 'players/vieja.webp' });
      prisma.player.update.mockResolvedValue(adminRow({ photoKey: null }));

      await service.update(1, { removePhoto: true });
      expect(prisma.player.update.mock.calls[0][0].data.photoKey).toBeNull();
      expect(storage.delete).toHaveBeenCalledWith('players/vieja.webp');
    });
  });

  describe('remove', () => {
    it('NO borra a un jugador con historial y explica por qué', async () => {
      prisma.player.findUnique.mockResolvedValue({
        name: 'José Pérez',
        photoKey: null,
        _count: { enrollments: 2, matchesAsA: 3, matchesAsB: 1 },
      });
      const error = await service.remove(1).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(ConflictException);
      const body = (error as ConflictException).getResponse() as { code: string; message: string };
      expect(body.code).toBe('PLAYER_HAS_HISTORY');
      expect(body.message).toContain('2 inscripción(es) y 4 partida(s)');
      expect(prisma.player.delete).not.toHaveBeenCalled();
    });

    it('borra a un jugador sin historial y su foto', async () => {
      prisma.player.findUnique.mockResolvedValue({
        name: 'Ana',
        photoKey: 'players/ana.webp',
        _count: { enrollments: 0, matchesAsA: 0, matchesAsB: 0 },
      });
      await service.remove(1);
      expect(prisma.player.delete).toHaveBeenCalledWith({ where: { id: 1 } });
      expect(storage.delete).toHaveBeenCalledWith('players/ana.webp');
    });
  });

  describe('lo público nunca expone datos de la cuenta', () => {
    it('el select público no incluye user ni email', () => {
      expect(Object.keys(PUBLIC_PLAYER_SELECT).sort()).toEqual(['category', 'city', 'id', 'name', 'photoKey']);
    });

    it('findPublic devuelve solo id, nombre, ciudad, categoría y foto', async () => {
      prisma.player.findUnique.mockResolvedValue({ id: 1, name: 'José', city: 'Bogotá', photoKey: null });
      const player = await service.findPublic(1);
      expect(Object.keys(player).sort()).toEqual(['category', 'city', 'id', 'name', 'photoUrl']);
      expect(prisma.player.findUnique).toHaveBeenCalledWith({ where: { id: 1 }, select: PUBLIC_PLAYER_SELECT });
    });
  });

  describe('búsqueda', () => {
    it('ignora tildes y mayúsculas, y exige cada palabra', () => {
      expect(buildPlayerWhere({ search: ' JOSÉ  pérez ', city: 'Bogotá' })).toEqual({
        AND: [
          { nameNormalized: { contains: 'jose' } },
          { nameNormalized: { contains: 'perez' } },
          { cityNormalized: 'bogota' },
        ],
      });
    });

    it('sin filtros no restringe nada', () => {
      expect(buildPlayerWhere({})).toEqual({});
    });

    it('filtra por jugadores con o sin cuenta', () => {
      expect(buildPlayerWhere({ hasAccount: true })).toEqual({ AND: [{ user: { isNot: null } }] });
      expect(buildPlayerWhere({ hasAccount: false })).toEqual({ AND: [{ user: { is: null } }] });
    });

    it('filtra por categoría', () => {
      expect(buildPlayerWhere({ category: 'PRIMERA' })).toEqual({ AND: [{ category: 'PRIMERA' }] });
    });
  });

  describe('cities', () => {
    it('agrupa ortografías distintas y muestra la más usada', async () => {
      prisma.player.groupBy.mockResolvedValue([
        { cityNormalized: 'bogota', city: 'Bogotá', _count: { _all: 5 } },
        { cityNormalized: 'bogota', city: 'Bogota', _count: { _all: 1 } },
        { cityNormalized: 'cali', city: 'Cali', _count: { _all: 2 } },
      ]);
      expect(await service.cities()).toEqual([
        { name: 'Bogotá', count: 6 },
        { name: 'Cali', count: 2 },
      ]);
    });
  });
});
