import {
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  UploadedFile,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '../auth/decorators/auth.decorators.js';
import { IdParam } from '../common/pipes/id-param.js';
import { Role } from '../generated/prisma/client.js';
import { ImageUpload, requireImage } from '../storage/image-upload.decorator.js';
import { AdminTournamentsQueryDto } from './dto/tournament.dto.js';
import { TournamentsService } from './tournaments.service.js';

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

  @Post(':id/knockout')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Generar cuadro: rehace la eliminación con "los que clasifiquen" (ronda de ajuste si hace falta)',
    description:
      'Solo para eliminaciones con entrants "AUTO". Usa el número real de clasificados (Σ por grupo de min(clasificados, elegibles)). ' +
      'Se puede mientras no haya partidas de eliminación en juego o jugadas.',
  })
  generateBracket(@IdParam() id: number) {
    return this.tournaments.generateBracket(id);
  }

  // La portada es un dato del torneo: solo SUPER_ADMIN (como editar los datos), aunque el
  // controlador admita ADMIN para las lecturas.
  @Roles(Role.SUPER_ADMIN)
  @Post(':id/cover')
  @ImageUpload()
  @ApiOperation({ summary: 'Subir o reemplazar la portada / afiche del torneo (SUPER_ADMIN; pública)' })
  uploadCover(@IdParam() id: number, @UploadedFile() file: Express.Multer.File | undefined) {
    return this.tournaments.uploadCover(id, requireImage(file));
  }

  @Roles(Role.SUPER_ADMIN)
  @Delete(':id/cover')
  @ApiOperation({ summary: 'Eliminar la portada del torneo (SUPER_ADMIN)' })
  deleteCover(@IdParam() id: number) {
    return this.tournaments.deleteCover(id);
  }
}
