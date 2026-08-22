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
import { Restaurant, StaffRole } from '@prisma/client';
import { AllowWithoutSubscription } from '../common/decorators/allow-without-subscription.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { assertTenantAccess } from '../common/utils/tenant.util';
import type { SafeUser } from '../users/safe-user';
import { CreateRestaurantDto } from './dto/create-restaurant.dto';
import { UpdateDeliveryDto } from './dto/update-delivery.dto';
import { UpdateRestaurantDto } from './dto/update-restaurant.dto';
import { RestaurantsService } from './restaurants.service';

/**
 * Restaurant is the tenant root, not a child resource — so "tenant
 * scoping" here means the requested :id must equal the caller's own
 * restaurantId (SYSTEM_ADMIN excepted). See assertTenantAccess.
 *
 * Who can do what mirrors PROJECT_REQUIREMENTS.md's role lists:
 * SYSTEM_ADMIN provisions/removes restaurants (Owner accounts don't
 * exist until a restaurant does); Owner has "everything inside the
 * restaurant" including editing its profile; Manager's permission list
 * doesn't include editing restaurant-level settings, only read access.
 */
@Controller('restaurants')
export class RestaurantsController {
  constructor(private readonly restaurantsService: RestaurantsService) {}

  @Roles(StaffRole.SYSTEM_ADMIN)
  @Post()
  create(@Body() dto: CreateRestaurantDto): Promise<Restaurant> {
    return this.restaurantsService.create(dto);
  }

  @Roles(StaffRole.SYSTEM_ADMIN)
  @Get()
  findAll(): Promise<Restaurant[]> {
    return this.restaurantsService.findAll();
  }

  // Readable even when the subscription has lapsed: the staff dashboard
  // loads its own restaurant on every page, including the subscription
  // page an expired Owner has to reach. Reading the profile is not the
  // paid functionality — everything that acts on the restaurant still is,
  // including PATCH below.
  @AllowWithoutSubscription()
  @Get(':id')
  findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: SafeUser,
  ): Promise<Restaurant> {
    assertTenantAccess(user, id);
    return this.restaurantsService.findOneOrThrow(id);
  }

  @Roles(StaffRole.SYSTEM_ADMIN, StaffRole.OWNER)
  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateRestaurantDto,
    @CurrentUser() user: SafeUser,
  ): Promise<Restaurant> {
    assertTenantAccess(user, id);
    return this.restaurantsService.update(id, dto);
  }

  // Narrower than PATCH :id in both what it accepts and who may call it —
  // see UpdateDeliveryDto for why a Manager gets this one setting and not
  // the rest of the profile.
  @Roles(StaffRole.MANAGER, StaffRole.OWNER, StaffRole.SYSTEM_ADMIN)
  @Patch(':id/delivery')
  updateDelivery(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateDeliveryDto,
    @CurrentUser() user: SafeUser,
  ): Promise<Restaurant> {
    assertTenantAccess(user, id);
    return this.restaurantsService.update(id, dto);
  }

  @Roles(StaffRole.SYSTEM_ADMIN)
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.restaurantsService.remove(id);
  }
}
