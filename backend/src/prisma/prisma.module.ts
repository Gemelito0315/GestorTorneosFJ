import { Global, Module } from '@nestjs/common';
import { PrismaService } from './prisma.service.js';

/** Módulo global: PrismaService se puede inyectar sin importar este módulo. */
@Global()
@Module({
  providers: [PrismaService],
  exports: [PrismaService],
})
export class PrismaModule {}
