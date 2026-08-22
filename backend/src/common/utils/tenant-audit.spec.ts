import { Logger } from '@nestjs/common';
import { NotFoundException } from '@nestjs/common';
import { StaffRole } from '@prisma/client';
import { assertTenantAccess } from './tenant.util';
import { SafeUser } from '../../users/safe-user';

function staff(overrides: Partial<SafeUser> = {}): SafeUser {
  return {
    id: 'user-1',
    restaurantId: 'restaurant-1',
    email: 'manager@example.test',
    name: 'Manager',
    role: StaffRole.MANAGER,
    emailVerifiedAt: new Date(),
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

/**
 * The response to a cross-tenant request is deliberately a bare 404 —
 * confirming a resource exists in a restaurant you don't belong to is
 * itself a leak. That non-disclosure is right for the caller and left
 * operators blind: a staff account walking other tenants' ids produced
 * log lines identical to somebody mistyping a URL.
 */
describe('assertTenantAccess auditing', () => {
  let warn: jest.SpyInstance;

  beforeEach(() => {
    warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('records a denial with the actor and the restaurant they reached for', () => {
    expect(() => assertTenantAccess(staff(), 'restaurant-2')).toThrow(
      NotFoundException,
    );

    expect(warn).toHaveBeenCalledTimes(1);
    const line = warn.mock.calls.flat().join(' ');
    expect(line).toContain('Tenant access denied');
    expect(line).toContain('user=user-1');
    expect(line).toContain('role=MANAGER');
    expect(line).toContain('restaurant=restaurant-1');
    expect(line).toContain('requested=restaurant-2');
  });

  it('records a denial when the resource has no tenant at all', () => {
    expect(() => assertTenantAccess(staff(), null)).toThrow(NotFoundException);

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls.flat().join(' ')).toContain('requested=none');
  });

  it('stays silent on ordinary same-tenant access', () => {
    expect(() => assertTenantAccess(staff(), 'restaurant-1')).not.toThrow();

    expect(warn).not.toHaveBeenCalled();
  });

  it('stays silent for SYSTEM_ADMIN, which legitimately crosses tenants', () => {
    expect(() =>
      assertTenantAccess(
        staff({ role: StaffRole.SYSTEM_ADMIN, restaurantId: null }),
        'restaurant-2',
      ),
    ).not.toThrow();

    expect(warn).not.toHaveBeenCalled();
  });

  it('still answers 404, so the log gained detail the response did not', () => {
    let thrown: unknown;
    try {
      assertTenantAccess(staff(), 'restaurant-2');
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(NotFoundException);
    // A bare 404 with no body detail — unchanged by the auditing above.
    expect((thrown as NotFoundException).getStatus()).toBe(404);
  });
});
