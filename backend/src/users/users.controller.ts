import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { StaffRole } from '@prisma/client';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { assertTenantAccess } from '../common/utils/tenant.util';
import { CreateStaffUserDto } from './dto/create-staff-user.dto';
import type { SafeUser } from './safe-user';
import { UsersService } from './users.service';

// Who may *look* at a restaurant's staff list. SYSTEM_ADMIN is here so
// platform support can answer "who has an account at this restaurant?"
// without asking the Owner to read it out.
const VIEW_STAFF_ROLES = [
  StaffRole.MANAGER,
  StaffRole.OWNER,
  StaffRole.SYSTEM_ADMIN,
] as const;

// Who may *change* it — and SYSTEM_ADMIN is deliberately not among them.
//
// These are an employer's accounts, not the platform's. Creating or
// deleting one is a staffing decision that belongs to the Owner (and to
// the Manager for the floor roles, if the Owner has given them a Manager
// login at all). A platform administrator has no way to know that a
// server left last week, and no business acting as if they did; oversight
// is not the same power as authority.
//
// It also removes a standing risk: with the admin account able to mint
// and remove logins in any restaurant, one compromised platform password
// was a way into every tenant's operations. Now it is a way to *see*
// them, which is bad but recoverable.
const MANAGE_STAFF_ROLES = [StaffRole.MANAGER, StaffRole.OWNER] as const;

/**
 * Employee management for a single restaurant's hall staff — the
 * "Manage employees" permission from PROJECT_REQUIREMENTS.md.
 *
 * Nested under the owning restaurant like Tables, so the :restaurantId
 * in the URL must equal the caller's own (assertTenantAccess);
 * SYSTEM_ADMIN is exempt from that scoping and can therefore *read* any
 * restaurant's staff list, which is how the admin console reaches this.
 * Reading is all it can do — see MANAGE_STAFF_ROLES. Kitchen Staff have
 * no access at all: they can't see or create colleagues.
 *
 * Only MANAGER, SERVER and KITCHEN_STAFF accounts are reachable here (see
 * CreateStaffUserDto and UsersService.assertCanManageRole): Owners come
 * from registration, System Admins from out-of-band provisioning.
 *
 * Manager and Kitchen Staff can be filled once per restaurant — a second
 * create for a role that already exists is a 409 (see
 * UsersService.createStaffUser). Freeing a role means deleting the
 * account holding it. Servers are uncapped: every waiter gets their own
 * login, which is what makes Order.servedById name a person.
 */
@Controller('restaurants/:restaurantId/staff')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Roles(...VIEW_STAFF_ROLES)
  @Get()
  findAll(
    @Param('restaurantId', ParseUUIDPipe) restaurantId: string,
    @CurrentUser() user: SafeUser,
  ): Promise<SafeUser[]> {
    assertTenantAccess(user, restaurantId);
    return this.usersService.findAllByRestaurant(restaurantId);
  }

  @Roles(...MANAGE_STAFF_ROLES)
  @Post()
  create(
    @Param('restaurantId', ParseUUIDPipe) restaurantId: string,
    @Body() dto: CreateStaffUserDto,
    @CurrentUser() user: SafeUser,
  ): Promise<SafeUser> {
    assertTenantAccess(user, restaurantId);
    this.usersService.assertCanManageRole(user, dto.role);
    return this.usersService.createStaffUser(restaurantId, dto);
  }

  @Roles(...MANAGE_STAFF_ROLES)
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @Param('restaurantId', ParseUUIDPipe) restaurantId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: SafeUser,
  ): Promise<void> {
    assertTenantAccess(user, restaurantId);

    // Deleting your own account would revoke your session mid-request and
    // could leave a restaurant with no one able to manage it.
    if (user.id === id) {
      throw new BadRequestException('You cannot delete your own account');
    }

    const target = await this.usersService.findById(id);

    // Role check runs against the *stored* role before deleting, so an
    // Owner or System Admin row can't be removed through this route.
    if (target && target.restaurantId === restaurantId) {
      this.usersService.assertCanManageRole(user, target.role);
    }

    await this.usersService.removeStaffUser(restaurantId, id);
  }
}
