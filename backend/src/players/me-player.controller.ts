import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '../auth/auth.types.js';
import { CurrentUser, Roles } from '../auth/decorators/auth.decorators.js';
import { Role } from '../generated/prisma/client.js';
import { PublicPlayerDto } from './dto/player.dto.js';
import { PlayersService } from './players.service.js';

@ApiTags('me')
@ApiBearerAuth()
@Roles(Role.PLAYER)
@Controller('me')
export class MePlayerController {
  constructor(private readonly players: PlayersService) {}

  @Get('player')
  @ApiOperation({ summary: 'Ficha del jugador que inició sesión' })
  @ApiOkResponse({ type: PublicPlayerDto })
  myPlayer(@CurrentUser() user: AuthUser) {
    return this.players.findMine(user);
  }
}
