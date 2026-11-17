import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Roles } from '../auth/decorators/auth.decorators.js';
import { Role } from '../generated/prisma/client.js';
import {
  AdminDto,
  CreateAdminDto,
  CreatedAdminDto,
  ListAdminsQueryDto,
  TemporaryPasswordDto,
} from './dto/admin.dto.js';
import { UsersService } from './users.service.js';

@ApiTags('admins')
@ApiBearerAuth()
@Roles(Role.SUPER_ADMIN)
@Controller('admins')
export class AdminsController {
  constructor(private readonly users: UsersService) {}

  @Post()
  @ApiOperation({
    summary: 'Crear un ADMIN (devuelve la contraseña temporal UNA sola vez)',
  })
  @ApiCreatedResponse({ type: CreatedAdminDto })
  @ApiConflictResponse({ description: 'Ya existe un usuario con ese email' })
  create(@Body() dto: CreateAdminDto): Promise<CreatedAdminDto> {
    return this.users.createAdmin(dto.email);
  }

  @Get()
  @ApiOperation({ summary: 'Listar admins' })
  @ApiOkResponse({ type: AdminDto, isArray: true })
  list(@Query() query: ListAdminsQueryDto): Promise<AdminDto[]> {
    return this.users.listAdmins(query.active);
  }

  @Patch(':id/activate')
  @ApiOperation({ summary: 'Activar un admin' })
  @ApiOkResponse({ type: AdminDto })
  activate(@Param('id', ParseIntPipe) id: number): Promise<AdminDto> {
    return this.users.setAdminActive(id, true);
  }

  @Patch(':id/deactivate')
  @ApiOperation({ summary: 'Desactivar un admin (pierde el acceso de inmediato)' })
  @ApiOkResponse({ type: AdminDto })
  deactivate(@Param('id', ParseIntPipe) id: number): Promise<AdminDto> {
    return this.users.setAdminActive(id, false);
  }

  @Post(':id/reset-password')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Generar una nueva contraseña temporal para un admin (UNA sola vez)',
  })
  @ApiOkResponse({ type: TemporaryPasswordDto })
  async resetPassword(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<TemporaryPasswordDto> {
    return { temporaryPassword: await this.users.resetAdminPassword(id) };
  }
}
