import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '../auth/auth.types.js';
import { CurrentUser, Public, Roles } from '../auth/decorators/auth.decorators.js';
import { IdParam } from '../common/pipes/id-param.js';
import { Role } from '../generated/prisma/client.js';
import {
  CategoryDistancesDto,
  ChangeEnrollmentCategoryDto,
  ChangeStatusDto,
  CreateTournamentDto,
  EnrollPlayerDto,
  MovePlayerDto,
  SwapPlayersDto,
  TournamentsQueryDto,
  UpdateEnrollmentDto,
  UpdateTournamentDto,
  ValidateConfigDto,
} from './dto/tournament.dto.js';
import { TournamentsService } from './tournaments.service.js';

@ApiTags('tournaments')
@Controller('tournaments')
export class TournamentsController {
  constructor(private readonly tournaments: TournamentsService) {}

  // ─────────────── Formato (SUPER_ADMIN) — antes de ':id' ───────────────

  @ApiBearerAuth()
  @Roles(Role.SUPER_ADMIN)
  @Get('templates')
  @ApiOperation({ summary: 'Plantillas de formato (punto de partida del asistente)' })
  templates() {
    return this.tournaments.templates();
  }

  @ApiBearerAuth()
  @Roles(Role.SUPER_ADMIN)
  @Post('validate-config')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Valida un formato (y opcionalmente con N jugadores) y devuelve el resumen' })
  validateConfig(@Body() dto: ValidateConfigDto) {
    return this.tournaments.validateConfig(dto);
  }

  // ─────────────── Público ───────────────

  @Public()
  @Get()
  @ApiOperation({ summary: 'Torneos publicados (programados, en curso o finalizados)' })
  list(@Query() query: TournamentsQueryDto) {
    return this.tournaments.listPublic(query);
  }

  @Public()
  @Get(':id')
  @ApiOperation({ summary: 'Detalle público: fases, grupos, partidas y cuadro (los borradores no se ven)' })
  findOne(@IdParam() id: number) {
    return this.tournaments.findPublic(id);
  }

  // ─────────────── Gestión (SUPER_ADMIN) ───────────────

  @ApiBearerAuth()
  @Roles(Role.SUPER_ADMIN)
  @Post()
  @ApiOperation({ summary: 'Crear torneo (queda en BORRADOR)' })
  create(@Body() dto: CreateTournamentDto, @CurrentUser() user: AuthUser) {
    return this.tournaments.create(dto, user);
  }

  @ApiBearerAuth()
  @Roles(Role.SUPER_ADMIN)
  @Patch(':id')
  @ApiOperation({ summary: 'Editar datos (BORRADOR/PROGRAMADO/EN_CURSO) o formato (solo BORRADOR; descarta el fixture)' })
  update(@IdParam() id: number, @Body() dto: UpdateTournamentDto) {
    return this.tournaments.update(id, dto);
  }

  @ApiBearerAuth()
  @Roles(Role.SUPER_ADMIN)
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Eliminar torneo y todos sus datos (inscripciones, fases, partidas y archivos)' })
  remove(@IdParam() id: number) {
    return this.tournaments.remove(id);
  }

  @ApiBearerAuth()
  @Roles(Role.SUPER_ADMIN)
  @Post(':id/fixture')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Generar o regenerar el fixture (antes de la primera partida)' })
  generateFixture(@IdParam() id: number) {
    return this.tournaments.generateFixture(id);
  }

  @ApiBearerAuth()
  @Roles(Role.SUPER_ADMIN)
  @Delete(':id/fixture')
  @ApiOperation({ summary: 'Descartar el fixture (solo BORRADOR)' })
  discardFixture(@IdParam() id: number) {
    return this.tournaments.discardFixture(id);
  }

  @ApiBearerAuth()
  @Roles(Role.SUPER_ADMIN)
  @Patch(':id/status')
  @ApiOperation({ summary: 'Cambiar estado (publicar, iniciar, finalizar, reabrir…)' })
  changeStatus(@IdParam() id: number, @Body() dto: ChangeStatusDto) {
    return this.tournaments.changeStatus(id, dto.status);
  }

  @ApiBearerAuth()
  @Roles(Role.SUPER_ADMIN)
  @Post(':id/groups/move')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Mover un jugador a otro grupo (regenera las partidas de grupos)' })
  movePlayer(@IdParam() id: number, @Body() dto: MovePlayerDto) {
    return this.tournaments.movePlayer(id, dto);
  }

  @ApiBearerAuth()
  @Roles(Role.SUPER_ADMIN)
  @Post(':id/groups/swap')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Intercambiar dos jugadores de grupo (regenera las partidas de grupos)' })
  swapPlayers(@IdParam() id: number, @Body() dto: SwapPlayersDto) {
    return this.tournaments.swapPlayers(id, dto);
  }

  @ApiBearerAuth()
  @Roles(Role.SUPER_ADMIN)
  @Put(':id/category-distances')
  @ApiOperation({
    summary: 'Hándicap: tabla de distancias por categoría (SUPER_ADMIN)',
    description:
      'Recalcula la distancia de cada inscrito con categoría. Solo hasta que se juegue la primera partida del torneo ' +
      '(después: 409 MATCHES_PLAYED).',
  })
  setCategoryDistances(@IdParam() id: number, @Body() dto: CategoryDistancesDto) {
    return this.tournaments.setCategoryDistances(id, dto);
  }

  // ─────────────── Inscripciones (ADMIN y SUPER_ADMIN) ───────────────

  @ApiBearerAuth()
  @Roles(Role.ADMIN)
  @Post(':id/players')
  @ApiOperation({ summary: 'Inscribir jugador (siembra opcional; con hándicap, la categoría define su distancia)' })
  enroll(@IdParam() id: number, @Body() dto: EnrollPlayerDto) {
    return this.tournaments.enroll(id, dto);
  }

  @ApiBearerAuth()
  @Roles(Role.ADMIN)
  @Patch(':id/players/:enrollmentId')
  @ApiOperation({ summary: 'Cambiar siembra / turno de una inscripción' })
  updateEnrollment(@IdParam() id: number, @IdParam('enrollmentId') enrollmentId: number, @Body() dto: UpdateEnrollmentDto) {
    return this.tournaments.updateEnrollment(id, enrollmentId, dto);
  }

  @ApiBearerAuth()
  @Roles(Role.ADMIN)
  @Patch(':id/players/:enrollmentId/category')
  @ApiOperation({
    summary: 'Hándicap: cambiar la categoría de un inscrito (y con ella su distancia)',
    description: 'Solo si ese jugador todavía no jugó ninguna partida del torneo (si no: 409 CATEGORY_LOCKED).',
  })
  changeCategory(
    @IdParam() id: number,
    @IdParam('enrollmentId') enrollmentId: number,
    @Body() dto: ChangeEnrollmentCategoryDto,
  ) {
    return this.tournaments.changeEnrollmentCategory(id, enrollmentId, dto.category);
  }

  @ApiBearerAuth()
  @Roles(Role.ADMIN)
  @Delete(':id/players/:enrollmentId')
  @ApiOperation({ summary: 'Retirar jugador del torneo' })
  withdraw(@IdParam() id: number, @IdParam('enrollmentId') enrollmentId: number) {
    return this.tournaments.withdraw(id, enrollmentId);
  }
}
