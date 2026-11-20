import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  Query,
  UploadedFile,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '../auth/decorators/auth.decorators.js';
import { IdParam } from '../common/pipes/id-param.js';
import { Role } from '../generated/prisma/client.js';
import { ImageUpload, requireImage } from '../storage/image-upload.decorator.js';
import { CreateShiftDto, DrawShiftDto, UpdateShiftDto } from './dto/shift.dto.js';
import { AdminTournamentsQueryDto } from './dto/tournament.dto.js';
import { ShiftsService } from './shifts.service.js';
import { TournamentsService } from './tournaments.service.js';

@ApiTags('tournaments')
@ApiBearerAuth()
@Roles(Role.ADMIN) // SUPER_ADMIN también
@Controller('admin/tournaments')
export class AdminTournamentsController {
  constructor(
    private readonly tournaments: TournamentsService,
    private readonly shifts: ShiftsService,
  ) {}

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

  // ─────────────── Horarios de grupos (turnos) ───────────────

  @Roles(Role.SUPER_ADMIN)
  @Post(':id/shifts')
  @ApiOperation({
    summary: 'Crear un turno de grupos: día, hora y mesas (SUPER_ADMIN)',
    description: 'El primer turno recibe a los inscritos sin turno. Si el torneo tenía un fixture sin turnos (en BORRADOR), se descarta.',
  })
  createShift(@IdParam() id: number, @Body() dto: CreateShiftDto) {
    return this.shifts.create(id, dto);
  }

  @Roles(Role.SUPER_ADMIN)
  @Patch(':id/shifts/:shiftId')
  @ApiOperation({
    summary: 'Editar un turno (SUPER_ADMIN)',
    description: 'Cambiar la hora puede renumerar los grupos; si cambiarían los de un turno ya empezado: 409 GROUP_NUMBERS_LOCKED.',
  })
  updateShift(@IdParam() id: number, @IdParam('shiftId') shiftId: number, @Body() dto: UpdateShiftDto) {
    return this.shifts.update(id, shiftId, dto);
  }

  @Roles(Role.SUPER_ADMIN)
  @Delete(':id/shifts/:shiftId')
  @ApiOperation({ summary: 'Eliminar un turno sin inscritos (SUPER_ADMIN)' })
  removeShift(@IdParam() id: number, @IdParam('shiftId') shiftId: number) {
    return this.shifts.remove(id, shiftId);
  }

  @Post(':id/shifts/:shiftId/draw')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Sortear (o volver a sortear) los grupos de un turno',
    description:
      'Grupos con numeración global, una mesa por grupo (si no alcanzan, se reparten y la respuesta trae tableWarning) y la hora del turno. ' +
      'Solo mientras ninguna partida del turno haya empezado.',
  })
  drawShift(@IdParam() id: number, @IdParam('shiftId') shiftId: number, @Body() dto: DrawShiftDto) {
    return this.shifts.draw(id, shiftId, dto);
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
