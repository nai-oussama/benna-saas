import { SetMetadata } from '@nestjs/common';
import { StaffRole } from '@prisma/client';

export const ROLES_KEY = 'roles';

/**
 * Restricts a route to the listed staff roles — the hardcoded per-role
 * guard approach from "Role Enforcement (MVP)" in PROJECT_REQUIREMENTS.md,
 * not a dynamic permission engine. Paired with RolesGuard.
 */
export const Roles = (...roles: StaffRole[]) => SetMetadata(ROLES_KEY, roles);
