import { NotFoundException } from '@nestjs/common';
import { StaffRole } from '@prisma/client';
import { SafeUser } from '../../users/safe-user';
import { assertTenantAccess } from './tenant.util';

function buildUser(overrides: Partial<SafeUser> = {}): SafeUser {
  return {
    id: 'user-1',
    restaurantId: 'restaurant-1',
    email: 'staff@example.test',
    name: 'Staff Member',
    role: StaffRole.MANAGER,
    emailVerifiedAt: null,
    createdAt: new Date('2026-01-01'),
    updatedAt: new Date('2026-01-01'),
    ...overrides,
  };
}

describe('assertTenantAccess', () => {
  it('allows a SYSTEM_ADMIN to access any restaurant, including a null one', () => {
    const admin = buildUser({
      role: StaffRole.SYSTEM_ADMIN,
      restaurantId: null,
    });

    expect(() => assertTenantAccess(admin, 'restaurant-999')).not.toThrow();
  });

  it('allows a staff user to access their own restaurant', () => {
    const user = buildUser({ restaurantId: 'restaurant-1' });

    expect(() => assertTenantAccess(user, 'restaurant-1')).not.toThrow();
  });

  it("rejects a staff user accessing another restaurant's resource", () => {
    const user = buildUser({ restaurantId: 'restaurant-1' });

    expect(() => assertTenantAccess(user, 'restaurant-2')).toThrow(
      NotFoundException,
    );
  });

  it('rejects a non-admin with no restaurantId of their own', () => {
    const user = buildUser({ restaurantId: null });

    expect(() => assertTenantAccess(user, 'restaurant-1')).toThrow(
      NotFoundException,
    );
  });
});
