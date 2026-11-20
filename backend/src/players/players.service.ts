import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { AuthUser } from '../auth/auth.types.js';
import { ErrorCode } from '../common/errors/error-codes.js';
import { cleanText, normalizeText, searchTerms } from '../common/utils/text.js';
import { Prisma, Role } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ImageService } from '../storage/image.service.js';
import { StorageService } from '../storage/storage.service.js';
import type { PlayerCategory } from '../tournaments/engine/categories.js';
import { UsersService } from '../users/users.service.js';
import type {
  AdminPlayerDto,
  AdminPlayersQueryDto,
  CityDto,
  CreatePlayerDto,
  Page,
  PlayerWithPasswordDto,
  PublicPlayerDto,
  PublicPlayersQueryDto,
  UpdatePlayerDto,
} from './dto/player.dto.js';

/** Campos públicos. NO incluye nada de la cuenta (email, estado…). */
export const PUBLIC_PLAYER_SELECT = {
  id: true,
  name: true,
  city: true,
  category: true,
  photoKey: true,
} as const satisfies Prisma.PlayerSelect;

/** Campos para el panel de administración (incluye la cuenta, nunca el hash). */
export const ADMIN_PLAYER_SELECT = {
  ...PUBLIC_PLAYER_SELECT,
  createdAt: true,
  updatedAt: true,
  user: { select: { id: true, email: true, isActive: true, mustChangePassword: true } },
} as const satisfies Prisma.PlayerSelect;

type PublicRow = Prisma.PlayerGetPayload<{ select: typeof PUBLIC_PLAYER_SELECT }>;
type AdminRow = Prisma.PlayerGetPayload<{ select: typeof ADMIN_PLAYER_SELECT }>;

const DEFAULT_LIMIT = 12;

/**
 * Filtro de búsqueda: cada palabra debe aparecer en el nombre normalizado
 * ("jose perez" encuentra "José Antonio Pérez"); la ciudad se compara normalizada.
 */
export function buildPlayerWhere(filters: {
  search?: string;
  city?: string;
  category?: PlayerCategory;
  hasAccount?: boolean;
}): Prisma.PlayerWhereInput {
  const and: Prisma.PlayerWhereInput[] = searchTerms(filters.search).map((term) => ({
    nameNormalized: { contains: term },
  }));
  const city = filters.city ? normalizeText(filters.city) : '';
  if (city) and.push({ cityNormalized: city });
  if (filters.category) and.push({ category: filters.category });
  if (filters.hasAccount !== undefined) {
    and.push({ user: filters.hasAccount ? { isNot: null } : { is: null } });
  }
  return and.length ? { AND: and } : {};
}

@Injectable()
export class PlayersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly images: ImageService,
    private readonly users: UsersService,
  ) {}

  // ─────────────── Consultas públicas ───────────────

  listPublic(query: PublicPlayersQueryDto): Promise<Page<PublicPlayerDto>> {
    return this.paginate<typeof PUBLIC_PLAYER_SELECT, PublicRow, PublicPlayerDto>(
      query,
      buildPlayerWhere(query),
      PUBLIC_PLAYER_SELECT,
      (row) => this.toPublic(row),
    );
  }

  async findPublic(id: number): Promise<PublicPlayerDto> {
    const row = await this.prisma.player.findUnique({ where: { id }, select: PUBLIC_PLAYER_SELECT });
    if (!row) throw this.notFound(id);
    return this.toPublic(row);
  }

  /** Ciudades sin duplicados ("Bogota" y "Bogotá" cuentan como una) y cuántos jugadores tiene cada una. */
  async cities(): Promise<CityDto[]> {
    const groups = await this.prisma.player.groupBy({
      by: ['cityNormalized', 'city'],
      _count: { _all: true },
    });
    const byCity = new Map<string, { name: string; best: number; count: number }>();
    for (const g of groups) {
      const entry = byCity.get(g.cityNormalized) ?? { name: g.city, best: 0, count: 0 };
      entry.count += g._count._all;
      if (g._count._all > entry.best) {
        entry.best = g._count._all; // la ortografía más usada es la que se muestra
        entry.name = g.city;
      }
      byCity.set(g.cityNormalized, entry);
    }
    return [...byCity.values()]
      .map(({ name, count }) => ({ name, count }))
      .sort((a, b) => a.name.localeCompare(b.name, 'es'));
  }

  async findMine(user: AuthUser): Promise<PublicPlayerDto> {
    if (!user.playerId) {
      throw new NotFoundException({
        code: ErrorCode.NOT_FOUND,
        message: 'Tu usuario no tiene una ficha de jugador asociada',
      });
    }
    return this.findPublic(user.playerId);
  }

  // ─────────────── Panel (ADMIN / SUPER_ADMIN) ───────────────

  listAdmin(query: AdminPlayersQueryDto): Promise<Page<AdminPlayerDto>> {
    return this.paginate<typeof ADMIN_PLAYER_SELECT, AdminRow, AdminPlayerDto>(
      query,
      buildPlayerWhere(query),
      ADMIN_PLAYER_SELECT,
      (row) => this.toAdmin(row),
    );
  }

  async create(dto: CreatePlayerDto, photo?: Express.Multer.File): Promise<PlayerWithPasswordDto> {
    const email = dto.email?.trim().toLowerCase();
    if (email && (await this.users.emailExists(email))) throw this.users.emailInUseError();

    const name = cleanText(dto.name);
    const city = await this.canonicalCity(dto.city);
    const credentials = email ? await this.users.temporaryCredentials() : null;
    const photoKey = photo ? await this.storePhoto(photo) : null;

    try {
      // Jugador + (opcional) su usuario PLAYER en una sola operación atómica
      const row = await this.prisma.player.create({
        data: {
          name,
          nameNormalized: normalizeText(name),
          city,
          cityNormalized: normalizeText(city),
          photoKey,
          category: dto.category ?? null,
          ...(email && credentials
            ? {
                user: {
                  create: {
                    email,
                    role: Role.PLAYER,
                    passwordHash: credentials.passwordHash,
                    mustChangePassword: true,
                  },
                },
              }
            : {}),
        },
        select: ADMIN_PLAYER_SELECT,
      });
      return {
        player: this.toAdmin(row),
        ...(credentials ? { temporaryPassword: credentials.temporaryPassword } : {}),
      };
    } catch (error) {
      if (photoKey) await this.storage.delete(photoKey); // no dejar archivos huérfanos
      throw this.isUniqueViolation(error) ? this.users.emailInUseError() : error;
    }
  }

  async update(id: number, dto: UpdatePlayerDto, photo?: Express.Multer.File): Promise<AdminPlayerDto> {
    const current = await this.prisma.player.findUnique({ where: { id }, select: { photoKey: true } });
    if (!current) throw this.notFound(id);

    const data: Prisma.PlayerUpdateInput = {};
    if (dto.name !== undefined) {
      data.name = cleanText(dto.name);
      data.nameNormalized = normalizeText(dto.name);
    }
    if (dto.city !== undefined) {
      const city = await this.canonicalCity(dto.city);
      data.city = city;
      data.cityNormalized = normalizeText(city);
    }

    if (dto.category !== undefined) data.category = dto.category;

    const newKey = photo ? await this.storePhoto(photo) : null;
    if (newKey) data.photoKey = newKey;
    else if (dto.removePhoto) data.photoKey = null;

    let row: AdminRow;
    try {
      row = await this.prisma.player.update({ where: { id }, data, select: ADMIN_PLAYER_SELECT });
    } catch (error) {
      if (newKey) await this.storage.delete(newKey);
      throw error;
    }

    // La foto anterior se borra solo cuando la base de datos ya se actualizó
    const photoChanged = newKey !== null || dto.removePhoto === true;
    if (photoChanged && current.photoKey && current.photoKey !== row.photoKey) {
      await this.storage.delete(current.photoKey);
    }
    return this.toAdmin(row);
  }

  async remove(id: number): Promise<void> {
    const player = await this.prisma.player.findUnique({
      where: { id },
      select: {
        name: true,
        photoKey: true,
        _count: { select: { enrollments: true, matchesAsA: true, matchesAsB: true } },
      },
    });
    if (!player) throw this.notFound(id);

    const { enrollments, matchesAsA, matchesAsB } = player._count;
    const matches = matchesAsA + matchesAsB;
    if (enrollments + matches > 0) {
      throw new ConflictException({
        code: ErrorCode.PLAYER_HAS_HISTORY,
        message:
          `No se puede eliminar a ${player.name} porque tiene historial ` +
          `(${enrollments} inscripción(es) y ${matches} partida(s)). ` +
          'Si ya no debe ingresar, desactiva su cuenta.',
      });
    }

    // Borra también su usuario (onDelete: Cascade en el schema)
    await this.prisma.player.delete({ where: { id } });
    if (player.photoKey) await this.storage.delete(player.photoKey);
  }

  async createAccount(id: number, emailInput: string): Promise<PlayerWithPasswordDto> {
    const player = await this.prisma.player.findUnique({
      where: { id },
      select: { user: { select: { id: true } } },
    });
    if (!player) throw this.notFound(id);
    if (player.user) {
      throw new ConflictException({
        code: ErrorCode.PLAYER_HAS_ACCOUNT,
        message: 'Este jugador ya tiene una cuenta',
      });
    }
    const email = emailInput.trim().toLowerCase();
    if (await this.users.emailExists(email)) throw this.users.emailInUseError();

    const { temporaryPassword, passwordHash } = await this.users.temporaryCredentials();
    try {
      await this.prisma.user.create({
        data: { email, role: Role.PLAYER, passwordHash, mustChangePassword: true, playerId: id },
      });
    } catch (error) {
      throw this.isUniqueViolation(error) ? this.users.emailInUseError() : error;
    }
    const row = await this.prisma.player.findUniqueOrThrow({ where: { id }, select: ADMIN_PLAYER_SELECT });
    return { player: this.toAdmin(row), temporaryPassword };
  }

  async resetPassword(id: number): Promise<string> {
    const userId = await this.accountUserId(id);
    return this.users.issueTemporaryPassword(userId);
  }

  async setAccountActive(id: number, isActive: boolean): Promise<AdminPlayerDto> {
    const userId = await this.accountUserId(id);
    await this.prisma.user.update({ where: { id: userId }, data: { isActive } });
    const row = await this.prisma.player.findUniqueOrThrow({ where: { id }, select: ADMIN_PLAYER_SELECT });
    return this.toAdmin(row);
  }

  // ─────────────── Ayudantes ───────────────

  /**
   * Unifica la ortografía de la ciudad: si ya existe "Bogotá" y llega "bogota",
   * se guarda "Bogotá" (la forma más usada). Si es nueva, se guarda tal como llegó.
   */
  async canonicalCity(input: string): Promise<string> {
    const city = cleanText(input);
    const [existing] = await this.prisma.player.groupBy({
      by: ['city'],
      where: { cityNormalized: normalizeText(city) },
      _count: { city: true },
      orderBy: { _count: { city: 'desc' } },
      take: 1,
    });
    return existing?.city ?? city;
  }

  private async storePhoto(photo: Express.Multer.File): Promise<string> {
    const image = await this.images.processAvatar(photo.buffer);
    return this.storage.save(image.data, {
      folder: 'players',
      extension: image.extension,
      contentType: image.contentType,
    });
  }

  private async accountUserId(playerId: number): Promise<number> {
    const player = await this.prisma.player.findUnique({
      where: { id: playerId },
      select: { user: { select: { id: true } } },
    });
    if (!player) throw this.notFound(playerId);
    if (!player.user) {
      throw new ConflictException({
        code: ErrorCode.PLAYER_WITHOUT_ACCOUNT,
        message: 'Este jugador no tiene cuenta. Créale una primero.',
      });
    }
    return player.user.id;
  }

  private async paginate<S extends Prisma.PlayerSelect, R, T>(
    query: { page?: number; limit?: number },
    where: Prisma.PlayerWhereInput,
    select: S,
    map: (row: R) => T,
  ): Promise<Page<T>> {
    const limit = query.limit ?? DEFAULT_LIMIT;
    const page = query.page ?? 1;
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.player.count({ where }),
      this.prisma.player.findMany({
        where,
        select,
        orderBy: [{ nameNormalized: 'asc' }, { id: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);
    return {
      items: (rows as unknown as R[]).map(map),
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  private toPublic(row: PublicRow): PublicPlayerDto {
    return {
      id: row.id,
      name: row.name,
      city: row.city,
      category: row.category,
      photoUrl: row.photoKey ? this.storage.publicUrl(row.photoKey) : null,
    };
  }

  private toAdmin(row: AdminRow): AdminPlayerDto {
    return Object.assign(this.toPublic(row), {
      account: row.user
        ? {
            userId: row.user.id,
            email: row.user.email,
            isActive: row.user.isActive,
            mustChangePassword: row.user.mustChangePassword,
          }
        : null,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    });
  }

  private isUniqueViolation(error: unknown): boolean {
    return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
  }

  private notFound(id: number) {
    return new NotFoundException({
      code: ErrorCode.NOT_FOUND,
      message: `No existe un jugador con id ${id}`,
    });
  }
}
