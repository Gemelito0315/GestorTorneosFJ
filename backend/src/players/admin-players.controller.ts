import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '../auth/decorators/auth.decorators.js';
import { Role } from '../generated/prisma/client.js';
import { AdminPlayersPageDto, AdminPlayersQueryDto } from './dto/player.dto.js';
import { PlayersService } from './players.service.js';

@ApiTags('players')
@ApiBearerAuth()
@Roles(Role.ADMIN) // SUPER_ADMIN también
@Controller('admin/players')
export class AdminPlayersController {
  constructor(private readonly players: PlayersService) {}

  @Get()
  @ApiOperation({ summary: 'Listado del panel (incluye email y estado de la cuenta)' })
  @ApiOkResponse({ type: AdminPlayersPageDto })
  list(@Query() query: AdminPlayersQueryDto) {
    return this.players.listAdmin(query);
  }
}
