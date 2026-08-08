import { NotFoundException } from '@nestjs/common';
import { StaffRole } from '@prisma/client';
import { SafeUser } from '../../users/safe-user';

/**
 * Enforces the Multi-Tenant Isolation Strategy from
 * PROJECT_REQUIREMENTS.md: a staff user may only act on resources
 * belonging to their own restaurant. SYSTEM_ADMIN is exempt — it manages
 * every restaurant, not one.
 *
 * Throws NotFoundException rather than ForbiddenException on mismatch:
 * confirming that a resource exists in a restaurant you don't belong to
 * is itself an information leak (the same non-disclosure principle
 * behind the QR token/session design elsewhere in this project).
 *
 * Every service method touching a tenant-scoped model should call this
 * (or filter by restaurantId directly in the query) before returning or
 * mutating anything — see "Multi-Tenant Isolation Strategy" for why this
 * is mandatory, not optional, per resource.
 */
export function assertTenantAccess(
  user: SafeUser,
  resourceRestaurantId: string | null,
): void {
  if (user.role === StaffRole.SYSTEM_ADMIN) {
    return;
  }

  if (!resourceRestaurantId || user.restaurantId !== resourceRestaurantId) {
    throw new NotFoundException();
  }
}
