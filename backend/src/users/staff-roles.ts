import { StaffRole } from '@prisma/client';

/**
 * Role facts shared by the modules that enforce them — Users (who may
 * create whom, how many of each) and Orders (which status transitions a
 * role may drive). Kept in one file so the two can't drift: a new role
 * added to StaffRole shows up here as a compile error in both records
 * below rather than silently defaulting to "unlimited" or "no label".
 */

export const STAFF_ROLE_LABELS: Record<StaffRole, string> = {
  [StaffRole.KITCHEN_STAFF]: 'Kitchen Staff',
  [StaffRole.SERVER]: 'Server',
  [StaffRole.MANAGER]: 'Manager',
  [StaffRole.OWNER]: 'Owner',
  [StaffRole.SYSTEM_ADMIN]: 'System Admin',
};

/**
 * Roles a restaurant may hold more than one account of.
 *
 * Every other role is a single shared login passed between whoever is on
 * shift, which is fine for a pass or an office. It is not fine for
 * waiting staff: servers work the floor individually, and Order.servedById
 * only means something if each server signs in as themselves.
 */
const MULTI_SEAT_ROLES: ReadonlySet<StaffRole> = new Set([StaffRole.SERVER]);

export function isMultiSeatRole(role: StaffRole): boolean {
  return MULTI_SEAT_ROLES.has(role);
}

/**
 * The value for User.roleSlot — the column the (restaurantId, roleSlot)
 * unique index caps at one row. NULL opts a role out of the cap entirely,
 * because Postgres treats NULLs in a unique index as distinct from each
 * other. See the comment on User.roleSlot in schema.prisma.
 *
 * Every write that sets `role` must set `roleSlot` from this function in
 * the same statement, or the cap silently stops applying to that row.
 */
export function roleSlotFor(role: StaffRole): StaffRole | null {
  return isMultiSeatRole(role) ? null : role;
}
