import { Logger, NotFoundException } from '@nestjs/common';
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
/**
 * Module-level rather than injected: assertTenantAccess is a plain
 * function called straight from controllers, and threading a provider
 * through every call site to reach it would be a larger change than the
 * thing being recorded.
 */
const logger = new Logger('TenantAccess');

export function assertTenantAccess(
  user: SafeUser,
  resourceRestaurantId: string | null,
): void {
  if (user.role === StaffRole.SYSTEM_ADMIN) {
    return;
  }

  if (!resourceRestaurantId || user.restaurantId !== resourceRestaurantId) {
    // Recorded before the throw, and deliberately *not* reflected in the
    // response.
    //
    // Answering 404 rather than 403 is the right call for the caller —
    // confirming that a resource exists in a restaurant you don't belong
    // to is itself a leak, which is the whole reason for this file. But
    // it also meant a staff account walking other tenants' ids produced
    // log lines identical to somebody mistyping a URL, so the one
    // signal that a tenant boundary was actually tested existed nowhere
    // at all. The response stays indistinguishable; the log does not.
    logger.warn(
      `Tenant access denied: user=${user.id} role=${user.role} ` +
        `restaurant=${user.restaurantId ?? 'none'} ` +
        `requested=${resourceRestaurantId ?? 'none'}`,
    );

    throw new NotFoundException();
  }
}
