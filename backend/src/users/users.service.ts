import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import bcrypt from 'bcryptjs';
import { ErrorCode } from '../common/errors/error-codes.js';
import { BCRYPT_ROUNDS, generateTemporaryPassword } from '../common/utils/password.js';
import { Prisma, Role } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { AdminDto, CreatedAdminDto } from './dto/admin.dto.js';

/** Campos públicos de un usuario (nunca el hash de la contraseña). */
const USER_PUBLIC_SELECT = {
  id: true,
  email: true,
  role: true,
  isActive: true,
  mustChangePassword: true,
  createdAt: true,
  updatedAt: true,
} as const;

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  // ─────────────── Admins (solo SUPER_ADMIN) ───────────────

  async createAdmin(email: string): Promise<CreatedAdminDto> {
    const temporaryPassword = generateTemporaryPassword();
    try {
      const admin = await this.prisma.user.create({
        data: {
          email: email.trim().toLowerCase(),
          role: Role.ADMIN,
          passwordHash: await bcrypt.hash(temporaryPassword, BCRYPT_ROUNDS),
          mustChangePassword: true,
        },
        select: USER_PUBLIC_SELECT,
      });
      return { ...admin, temporaryPassword };
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException({
          code: ErrorCode.EMAIL_IN_USE,
          message: 'Ya existe un usuario con ese email',
        });
      }
      throw error;
    }
  }

  listAdmins(active?: boolean): Promise<AdminDto[]> {
    return this.prisma.user.findMany({
      where: { role: Role.ADMIN, ...(active === undefined ? {} : { isActive: active }) },
      select: USER_PUBLIC_SELECT,
      orderBy: { createdAt: 'desc' },
    });
  }

  async setAdminActive(id: number, isActive: boolean): Promise<AdminDto> {
    await this.findUserWithRoleOrThrow(id, Role.ADMIN);
    return this.prisma.user.update({
      where: { id },
      data: { isActive },
      select: USER_PUBLIC_SELECT,
    });
  }

  async resetAdminPassword(id: number): Promise<string> {
    await this.findUserWithRoleOrThrow(id, Role.ADMIN);
    return this.issueTemporaryPassword(id);
  }

  // ─────────────── Reutilizable (también para jugadores) ───────────────

  /**
   * Genera una contraseña temporal, obliga a cambiarla en el próximo login
   * e invalida los tokens que el usuario tuviera abiertos.
   */
  async issueTemporaryPassword(userId: number): Promise<string> {
    const temporaryPassword = generateTemporaryPassword();
    await this.prisma.user.update({
      where: { id: userId },
      data: {
        passwordHash: await bcrypt.hash(temporaryPassword, BCRYPT_ROUNDS),
        mustChangePassword: true,
        passwordChangedAt: new Date(),
      },
    });
    return temporaryPassword;
  }

  /** Busca un usuario con un rol concreto; si no existe (o es de otro rol), 404. */
  async findUserWithRoleOrThrow(id: number, role: Role) {
    const user = await this.prisma.user.findFirst({
      where: { id, role },
      select: { id: true },
    });
    if (!user) {
      throw new NotFoundException({
        code: ErrorCode.NOT_FOUND,
        message: `No existe un usuario ${role} con id ${id}`,
      });
    }
    return user;
  }
}
