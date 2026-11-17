import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '../auth/decorators/auth.decorators.js';
import { IdParam } from '../common/pipes/id-param.js';
import { Role } from '../generated/prisma/client.js';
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
}
