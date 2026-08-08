import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { StaffRole, Table } from '@prisma/client';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { assertTenantAccess } from '../common/utils/tenant.util';
import type { SafeUser } from '../users/safe-user';
import { CreateTableDto } from './dto/create-table.dto';
import { UpdateTableDto } from './dto/update-table.dto';
import { TablesService } from './tables.service';

const MUTATE_ROLES = [
  StaffRole.MANAGER,
  StaffRole.OWNER,
  StaffRole.SYSTEM_ADMIN,
] as const;

/**
 * Nested under the owning restaurant, e.g.
 * POST /restaurants/:restaurantId/tables — the :restaurantId in the URL
 * must equal the caller's own restaurantId (assertTenantAccess),
 * SYSTEM_ADMIN excepted. Read access (@Get) is open to any authenticated
 * staff of that restaurant, including Kitchen Staff; mutating a table —
 * including regenerating its QR code — is Manager/Owner/Admin only, per
 * the "Manage tables" / "Generate QR Codes" permissions in
 * PROJECT_REQUIREMENTS.md.
 */
@Controller('restaurants/:restaurantId/tables')
export class TablesController {
  constructor(private readonly tablesService: TablesService) {}

  @Roles(...MUTATE_ROLES)
  @Post()
  create(
    @Param('restaurantId', ParseUUIDPipe) restaurantId: string,
    @Body() dto: CreateTableDto,
    @CurrentUser() user: SafeUser,
  ): Promise<Table> {
    assertTenantAccess(user, restaurantId);
    return this.tablesService.create(restaurantId, dto);
  }

  @Get()
  findAll(
    @Param('restaurantId', ParseUUIDPipe) restaurantId: string,
    @CurrentUser() user: SafeUser,
  ): Promise<Table[]> {
    assertTenantAccess(user, restaurantId);
    return this.tablesService.findAll(restaurantId);
  }

  @Get(':id')
  findOne(
    @Param('restaurantId', ParseUUIDPipe) restaurantId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: SafeUser,
  ): Promise<Table> {
    assertTenantAccess(user, restaurantId);
    return this.tablesService.findOneOrThrow(restaurantId, id);
  }

  @Roles(...MUTATE_ROLES)
  @Patch(':id')
  update(
    @Param('restaurantId', ParseUUIDPipe) restaurantId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateTableDto,
    @CurrentUser() user: SafeUser,
  ): Promise<Table> {
    assertTenantAccess(user, restaurantId);
    return this.tablesService.update(restaurantId, id, dto);
  }

  @Roles(...MUTATE_ROLES)
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @Param('restaurantId', ParseUUIDPipe) restaurantId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: SafeUser,
  ): Promise<void> {
    assertTenantAccess(user, restaurantId);
    return this.tablesService.remove(restaurantId, id);
  }

  @Roles(...MUTATE_ROLES)
  @Post(':id/regenerate-qr')
  regenerateQr(
    @Param('restaurantId', ParseUUIDPipe) restaurantId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: SafeUser,
  ): Promise<Table> {
    assertTenantAccess(user, restaurantId);
    return this.tablesService.regenerateQrToken(restaurantId, id);
  }
}
