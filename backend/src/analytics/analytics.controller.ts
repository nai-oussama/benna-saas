import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import { StaffRole } from '@prisma/client';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { assertTenantAccess } from '../common/utils/tenant.util';
import type { SafeUser } from '../users/safe-user';
import { AnalyticsService, ManagerDashboard } from './analytics.service';

/**
 * Manager Dashboard. Unlike the mostly-open-to-any-staff read endpoints
 * elsewhere, this is restricted to Manager/Owner/Admin — Kitchen Staff's
 * permission list doesn't include "View analytics".
 *
 * MVP is REST + client-side polling only, no realtime push — see
 * "Realtime Updates (Scope Clarified)": live analytics push is a
 * nice-to-have, not required for first release.
 */
@Controller('restaurants/:restaurantId/analytics')
export class AnalyticsController {
  constructor(private readonly analyticsService: AnalyticsService) {}

  @Roles(StaffRole.MANAGER, StaffRole.OWNER, StaffRole.SYSTEM_ADMIN)
  @Get('dashboard')
  getDashboard(
    @Param('restaurantId', ParseUUIDPipe) restaurantId: string,
    @CurrentUser() user: SafeUser,
  ): Promise<ManagerDashboard> {
    assertTenantAccess(user, restaurantId);
    return this.analyticsService.getManagerDashboard(restaurantId);
  }
}
