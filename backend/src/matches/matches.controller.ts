import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  Put,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { memoryStorage } from 'multer';
import type { AuthUser } from '../auth/auth.types.js';
import { CurrentUser, Roles } from '../auth/decorators/auth.decorators.js';
import { ErrorCode } from '../common/errors/error-codes.js';
import { IdParam } from '../common/pipes/id-param.js';
import { Role } from '../generated/prisma/client.js';
import { MAX_IMAGE_BYTES } from '../storage/image.service.js';
import {
  AnnulResultDto,
  MatchResultDto,
  MatchStatusDto,
  ResolveTieDto,
  RetirePlayerDto,
  ScheduleMatchDto,
  WalkoverDto,
} from './dto/match.dto.js';
import { MatchesService } from './matches.service.js';

/** Foto de planilla en memoria (máx. 5 MB, un archivo); el contenido real lo valida ImageService. */
const PhotoUpload = () =>
  UseInterceptors(
    FileInterceptor('photo', {
      storage: memoryStorage(),
      limits: { fileSize: MAX_IMAGE_BYTES, files: 1 },
    }),
  );

/** Partidas y resultados (ADMIN y SUPER_ADMIN). Las lecturas públicas van en el detalle del torneo. */
@ApiTags('matches')
@ApiBearerAuth()
@Roles(Role.ADMIN)
@Controller('admin')
export class MatchesController {
  constructor(private readonly matches: MatchesService) {}

  @Get('matches/:id')
  @ApiOperation({ summary: 'Partida con sus reglas (distancia y ventaja de cada lado) e historial de cambios' })
  findOne(@IdParam() id: number) {
    return this.matches.findAdmin(id);
  }

  @Post('matches/:id/sheet-photo')
  @PhotoUpload()
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Subir o reemplazar la foto de la planilla / marcador de la partida' })
  uploadSheetPhoto(
    @IdParam() id: number,
    @UploadedFile() file: Express.Multer.File,
    @CurrentUser() user: AuthUser,
  ) {
    if (!file) {
      throw new BadRequestException({
        code: ErrorCode.INVALID_IMAGE,
        message: 'Debes seleccionar una imagen válida (JPG, PNG o WEBP)',
      });
    }
    return this.matches.uploadSheetPhoto(id, file, user);
  }

  @Delete('matches/:id/sheet-photo')
  @ApiOperation({ summary: 'Eliminar la foto de la planilla de la partida' })
  deleteSheetPhoto(@IdParam() id: number, @CurrentUser() user: AuthUser) {
    return this.matches.deleteSheetPhoto(id, user);
  }

  @Patch('matches/:id/schedule')
  @ApiOperation({ summary: 'Programar fecha/hora y mesa (PROGRAMADO o EN_CURSO)' })
  schedule(@IdParam() id: number, @Body() dto: ScheduleMatchDto, @CurrentUser() user: AuthUser) {
    return this.matches.schedule(id, dto, user);
  }

  @Patch('matches/:id/status')
  @ApiOperation({ summary: 'Poner en juego / volver a pendiente (EN_CURSO)' })
  setStatus(@IdParam() id: number, @Body() dto: MatchStatusDto, @CurrentUser() user: AuthUser) {
    return this.matches.setStatus(id, dto.status, user);
  }

  @Put('matches/:id/result')
  @ApiOperation({ summary: 'Cargar o corregir el resultado (el ganador se calcula solo)' })
  saveResult(@IdParam() id: number, @Body() dto: MatchResultDto, @CurrentUser() user: AuthUser) {
    return this.matches.saveResult(id, dto, user);
  }

  @Post('matches/:id/walkover')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Registrar W.O. (gana el lado indicado; no cuenta para promedios)' })
  walkover(@IdParam() id: number, @Body() dto: WalkoverDto, @CurrentUser() user: AuthUser) {
    return this.matches.walkover(id, dto, user);
  }

  @Delete('matches/:id/result')
  @ApiOperation({ summary: 'Anular el resultado (vuelve a PENDIENTE) si no afecta partidas ya jugadas' })
  annul(@IdParam() id: number, @Body() dto: AnnulResultDto, @CurrentUser() user: AuthUser) {
    return this.matches.annul(id, dto ?? {}, user);
  }

  @Get('tournaments/:id/players/:enrollmentId/retire-preview')
  @ApiOperation({ summary: 'Qué partidas se darían por perdidas si el jugador se retira ahora' })
  previewRetirement(@IdParam() id: number, @IdParam('enrollmentId') enrollmentId: number) {
    return this.matches.previewRetirement(id, enrollmentId);
  }

  @Post('tournaments/:id/players/:enrollmentId/retire')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Retirar a un jugador con el torneo EN_CURSO (sus partidas pendientes las gana el rival)' })
  retire(
    @IdParam() id: number,
    @IdParam('enrollmentId') enrollmentId: number,
    @Body() dto: RetirePlayerDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.matches.retire(id, enrollmentId, dto, user);
  }

  @Post('tournaments/:id/tiebreaks')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Fijar a mano el orden de un empate sin resolver (sorteo / partida extra)' })
  resolveTie(@IdParam() id: number, @Body() dto: ResolveTieDto, @CurrentUser() user: AuthUser) {
    return this.matches.resolveTie(id, dto, user);
  }
}
