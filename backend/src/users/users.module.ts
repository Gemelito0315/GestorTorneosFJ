import { Module } from '@nestjs/common';
import { AdminsController } from './admins.controller.js';
import { UsersService } from './users.service.js';

@Module({
  controllers: [AdminsController],
  providers: [UsersService],
  exports: [UsersService],
})
export class UsersModule {}
