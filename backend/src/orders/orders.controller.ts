import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Query,
} from '@nestjs/common';
import { Order, OrderStatus, StaffRole } from '@prisma/client';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { assertTenantAccess } from '../common/utils/tenant.util';
import type { SafeUser } from '../users/safe-user';
import { UpdateOrderStatusDto } from './dto/update-order-status.dto';
import { OrdersService } from './orders.service';

function parseStatusFilter(
  status: string | string[] | undefined,
): OrderStatus[] | undefined {
  if (!status) {
    return undefined;
  }

  const values = (Array.isArray(status) ? status : status.split(',')).map(
    (value) => value.trim(),
  );

  for (const value of values) {
    if (!Object.values(OrderStatus).includes(value as OrderStatus)) {
      throw new BadRequestException(`Invalid status filter: ${value}`);
    }
  }

  return values as OrderStatus[];
}

/**
 * Staff-facing order management, nested under the owning restaurant.
 * Read access is open to any authenticated staff (Kitchen Staff needs it
 * as much as Manager/Owner); the status-transition rules and per-role
 * restrictions live in OrdersService, since which target statuses are
 * allowed depends on the order's *current* status, not just the caller's
 * role — something a static @Roles() check on the route can't express.
 */
@Controller('restaurants/:restaurantId/orders')
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Get()
  findAll(
    @Param('restaurantId', ParseUUIDPipe) restaurantId: string,
    @CurrentUser() user: SafeUser,
    @Query('status') status?: string | string[],
  ): Promise<Order[]> {
    assertTenantAccess(user, restaurantId);
    return this.ordersService.findAll(restaurantId, parseStatusFilter(status));
  }

  // Registered before ':id' — otherwise Nest would match "kitchen" as an
  // :id value and fail it with ParseUUIDPipe instead of reaching this route.
  @Get('kitchen')
  findKitchenQueue(
    @Param('restaurantId', ParseUUIDPipe) restaurantId: string,
    @CurrentUser() user: SafeUser,
  ): Promise<Order[]> {
    assertTenantAccess(user, restaurantId);
    return this.ordersService.findKitchenQueue(restaurantId);
  }

  @Get(':id')
  findOne(
    @Param('restaurantId', ParseUUIDPipe) restaurantId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: SafeUser,
  ): Promise<Order> {
    assertTenantAccess(user, restaurantId);
    return this.ordersService.findOneOrThrow(restaurantId, id);
  }

  @Roles(
    StaffRole.KITCHEN_STAFF,
    StaffRole.SERVER,
    StaffRole.MANAGER,
    StaffRole.OWNER,
    StaffRole.SYSTEM_ADMIN,
  )
  @Patch(':id/status')
  updateStatus(
    @Param('restaurantId', ParseUUIDPipe) restaurantId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateOrderStatusDto,
    @CurrentUser() user: SafeUser,
  ): Promise<Order> {
    assertTenantAccess(user, restaurantId);
    return this.ordersService.updateStatus(restaurantId, id, dto.status, user);
  }
}
