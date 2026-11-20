import { Module } from '@nestjs/common';
import { AdminTournamentsController } from './admin-tournaments.controller.js';
import { CheckInService } from './check-in.service.js';
import { ShiftsService } from './shifts.service.js';
import { TournamentsController } from './tournaments.controller.js';
import { TournamentsService } from './tournaments.service.js';

@Module({
  controllers: [TournamentsController, AdminTournamentsController],
  providers: [TournamentsService, ShiftsService, CheckInService],
  exports: [TournamentsService],
})
export class TournamentsModule {}
