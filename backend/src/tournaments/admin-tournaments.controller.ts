import {
  BadRequestException,
  Controller,
  Delete,
  Get,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { memoryStorage } from 'multer';
import { Roles } from '../auth/decorators/auth.decorators.js';
import { ErrorCode } from '../common/errors/error-codes.js';
import { IdParam } from '../common/pipes/id-param.js';
import { Role } from '../generated/prisma/client.js';
import { MAX_IMAGE_BYTES } from '../storage/image.service.js';
import { AdminTournamentsQueryDto } from './dto/tournament.dto.js';
import { TournamentsService } from './tournaments.service.js';

const PhotoUpload = () =>
  UseInterceptors(
    FileInterceptor('photo', {
      storage: memoryStorage(),
      limits: { fileSize: MAX_IMAGE_BYTES, files: 1 },
    }),
  );

@ApiTags('tournaments')
@ApiBearerAuth()
@Roles(Role.ADMIN) // SUPER_ADMIN también
@Controller('admin/tournaments')
export class AdminTournamentsController {
  constructor(private readonly tournaments: TournamentsService) {}

  @Get()
  @ApiOperation({ summary: 'Todos los torneos, incluidos los borradores' })
  list(@Query() query: AdminTournamentsQueryDto) {
    return this.tournaments.listAdmin(query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Detalle para el panel: inscripciones, conteo de partidas y acciones permitidas' })
  findOne(@IdParam() id: number) {
    return this.tournaments.findAdmin(id);
  }

  @Post(':id/cover')
  @PhotoUpload()
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Subir o reemplazar la foto de portada / afiche del torneo' })
  uploadCover(
    @IdParam() id: number,
    @UploadedFile() file: Express.Multer.File,
  ) {
    if (!file) {
      throw new BadRequestException({
        code: ErrorCode.INVALID_IMAGE,
        message: 'Debes seleccionar una imagen válida (JPG, PNG o WEBP)',
      });
    }
    return this.tournaments.uploadCover(id, file);
  }

  @Delete(':id/cover')
  @ApiOperation({ summary: 'Eliminar la foto de portada del torneo' })
  deleteCover(@IdParam() id: number) {
    return this.tournaments.deleteCover(id);
  }
}
