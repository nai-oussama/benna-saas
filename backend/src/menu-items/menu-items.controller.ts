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
import { MenuItem, StaffRole } from '@prisma/client';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { assertTenantAccess } from '../common/utils/tenant.util';
import type { SafeUser } from '../users/safe-user';
import { CreateMenuItemDto } from './dto/create-menu-item.dto';
import { UpdateMenuItemDto } from './dto/update-menu-item.dto';
import { MenuItemsService } from './menu-items.service';

const MUTATE_ROLES = [
  StaffRole.MANAGER,
  StaffRole.OWNER,
  StaffRole.SYSTEM_ADMIN,
] as const;

/**
 * Staff-facing menu item management, nested under the owning restaurant.
 * The customer-facing browsing view lives separately in src/menu/ — this
 * controller is CRUD for staff, that one is read-only for customers,
 * scoped by the QR-scan session rather than a staff JWT.
 */
@Controller('restaurants/:restaurantId/menu-items')
export class MenuItemsController {
  constructor(private readonly menuItemsService: MenuItemsService) {}

  @Roles(...MUTATE_ROLES)
  @Post()
  create(
    @Param('restaurantId', ParseUUIDPipe) restaurantId: string,
    @Body() dto: CreateMenuItemDto,
    @CurrentUser() user: SafeUser,
  ): Promise<MenuItem> {
    assertTenantAccess(user, restaurantId);
    return this.menuItemsService.create(restaurantId, dto);
  }

  @Get()
  findAll(
    @Param('restaurantId', ParseUUIDPipe) restaurantId: string,
    @CurrentUser() user: SafeUser,
  ): Promise<MenuItem[]> {
    assertTenantAccess(user, restaurantId);
    return this.menuItemsService.findAll(restaurantId);
  }

  @Get(':id')
  findOne(
    @Param('restaurantId', ParseUUIDPipe) restaurantId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: SafeUser,
  ): Promise<MenuItem> {
    assertTenantAccess(user, restaurantId);
    return this.menuItemsService.findOneOrThrow(restaurantId, id);
  }

  @Roles(...MUTATE_ROLES)
  @Patch(':id')
  update(
    @Param('restaurantId', ParseUUIDPipe) restaurantId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateMenuItemDto,
    @CurrentUser() user: SafeUser,
  ): Promise<MenuItem> {
    assertTenantAccess(user, restaurantId);
    return this.menuItemsService.update(restaurantId, id, dto);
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
    return this.menuItemsService.remove(restaurantId, id);
  }
}
