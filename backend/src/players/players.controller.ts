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
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConflictResponse,
  ApiConsumes,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { memoryStorage } from 'multer';
import { Public, Roles } from '../auth/decorators/auth.decorators.js';
import { IdParam } from '../common/pipes/id-param.js';
import { Role } from '../generated/prisma/client.js';
import { MAX_IMAGE_BYTES } from '../storage/image.service.js';
import { TemporaryPasswordDto } from '../users/dto/admin.dto.js';
import {
  AdminPlayerDto,
  CityDto,
  CreateAccountDto,
  CreatePlayerDto,
  PlayerWithPasswordDto,
  PublicPlayerDto,
  PublicPlayersPageDto,
  PublicPlayersQueryDto,
  UpdatePlayerDto,
} from './dto/player.dto.js';
import { PlayersService } from './players.service.js';

/** Foto en memoria (máx. 5 MB, un archivo); el contenido real lo valida ImageService. */
const PhotoUpload = () =>
  UseInterceptors(
    FileInterceptor('photo', {
      storage: memoryStorage(),
      limits: { fileSize: MAX_IMAGE_BYTES, files: 1, fields: 10 },
    }),
  );

const photoProperty = {
  photo: { type: 'string', format: 'binary', description: 'JPG, PNG o WEBP, máx. 5 MB (opcional)' },
};

@ApiTags('players')
@Controller('players')
export class PlayersController {
  constructor(private readonly players: PlayersService) {}

  // ─────────────── Público ───────────────

  @Public()
  @Get()
  @ApiOperation({ summary: 'Buscar jugadores (público, paginado, sin distinguir tildes)' })
  @ApiOkResponse({ type: PublicPlayersPageDto })
  list(@Query() query: PublicPlayersQueryDto) {
    return this.players.listPublic(query);
  }

  @Public()
  @Get('cities')
  @ApiOperation({ summary: 'Ciudades con jugadores (para el filtro)' })
  @ApiOkResponse({ type: CityDto, isArray: true })
  cities() {
    return this.players.cities();
  }

  @Public()
  @Get(':id')
  @ApiOperation({ summary: 'Perfil público de un jugador (sin email ni datos de cuenta)' })
  @ApiOkResponse({ type: PublicPlayerDto })
  findOne(@IdParam() id: number) {
    return this.players.findPublic(id);
  }

  // ─────────────── ADMIN / SUPER_ADMIN ───────────────

  @ApiBearerAuth()
  @Roles(Role.ADMIN)
  @Post()
  @PhotoUpload()
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['name', 'city'],
      properties: {
        name: { type: 'string', example: 'José Pérez' },
        city: { type: 'string', example: 'Bogotá' },
        email: { type: 'string', description: 'Opcional: crea su cuenta con contraseña temporal' },
        ...photoProperty,
      },
    },
  })
  @ApiOperation({ summary: 'Registrar jugador (con email → también su cuenta; contraseña UNA sola vez)' })
  @ApiCreatedResponse({ type: PlayerWithPasswordDto })
  @ApiConflictResponse({ description: 'Ya existe un usuario con ese email' })
  create(@Body() dto: CreatePlayerDto, @UploadedFile() photo?: Express.Multer.File) {
    return this.players.create(dto, photo);
  }

  @ApiBearerAuth()
  @Roles(Role.ADMIN)
  @Patch(':id')
  @PhotoUpload()
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        city: { type: 'string' },
        removePhoto: { type: 'boolean', description: 'true para quitar la foto' },
        ...photoProperty,
      },
    },
  })
  @ApiOperation({ summary: 'Editar nombre, ciudad y/o foto (la foto anterior se borra)' })
  @ApiOkResponse({ type: AdminPlayerDto })
  update(
    @IdParam() id: number,
    @Body() dto: UpdatePlayerDto,
    @UploadedFile() photo?: Express.Multer.File,
  ) {
    return this.players.update(id, dto, photo);
  }

  @ApiBearerAuth()
  @Roles(Role.ADMIN)
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Eliminar jugador (no se puede si tiene historial)' })
  @ApiNoContentResponse()
  @ApiConflictResponse({ description: 'PLAYER_HAS_HISTORY' })
  remove(@IdParam() id: number) {
    return this.players.remove(id);
  }

  @ApiBearerAuth()
  @Roles(Role.ADMIN)
  @Post(':id/account')
  @ApiOperation({ summary: 'Crear la cuenta de un jugador que no tenía (contraseña UNA sola vez)' })
  @ApiCreatedResponse({ type: PlayerWithPasswordDto })
  createAccount(@IdParam() id: number, @Body() dto: CreateAccountDto) {
    return this.players.createAccount(id, dto.email);
  }

  @ApiBearerAuth()
  @Roles(Role.ADMIN)
  @Post(':id/reset-password')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Nueva contraseña temporal para el jugador (UNA sola vez)' })
  @ApiOkResponse({ type: TemporaryPasswordDto })
  async resetPassword(@IdParam() id: number): Promise<TemporaryPasswordDto> {
    return { temporaryPassword: await this.players.resetPassword(id) };
  }

  @ApiBearerAuth()
  @Roles(Role.ADMIN)
  @Patch(':id/account/activate')
  @ApiOperation({ summary: 'Activar la cuenta del jugador' })
  @ApiOkResponse({ type: AdminPlayerDto })
  activate(@IdParam() id: number) {
    return this.players.setAccountActive(id, true);
  }

  @ApiBearerAuth()
  @Roles(Role.ADMIN)
  @Patch(':id/account/deactivate')
  @ApiOperation({ summary: 'Desactivar la cuenta del jugador (pierde el acceso de inmediato)' })
  @ApiOkResponse({ type: AdminPlayerDto })
  deactivate(@IdParam() id: number) {
    return this.players.setAccountActive(id, false);
  }
}
