import { Module } from '@nestjs/common';
import { UsersModule } from '../users/users.module.js';
import { AdminPlayersController } from './admin-players.controller.js';
import { MePlayerController } from './me-player.controller.js';
import { PlayersController } from './players.controller.js';
import { PlayersService } from './players.service.js';

@Module({
  imports: [UsersModule],
  controllers: [PlayersController, AdminPlayersController, MePlayerController],
  providers: [PlayersService],
  exports: [PlayersService],
})
export class PlayersModule {}
