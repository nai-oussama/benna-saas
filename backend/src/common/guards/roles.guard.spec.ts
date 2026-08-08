import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { StaffRole } from '@prisma/client';
import { RolesGuard } from './roles.guard';

function buildContext(user?: { role: StaffRole }): ExecutionContext {
  return {
    getHandler: () => ({}),
    getClass: () => ({}),
    switchToHttp: () => ({
      getRequest: () => ({ user }),
    }),
  } as unknown as ExecutionContext;
}

function buildGuard(requiredRoles: StaffRole[] | undefined): RolesGuard {
  const reflector = {
    getAllAndOverride: jest.fn().mockReturnValue(requiredRoles),
  } as unknown as Reflector;

  return new RolesGuard(reflector);
}

describe('RolesGuard', () => {
  it('allows access when the route has no @Roles() metadata', () => {
    const guard = buildGuard(undefined);

    expect(
      guard.canActivate(buildContext({ role: StaffRole.KITCHEN_STAFF })),
    ).toBe(true);
  });

  it('allows access when the user role is in the required list', () => {
    const guard = buildGuard([StaffRole.MANAGER, StaffRole.OWNER]);

    expect(guard.canActivate(buildContext({ role: StaffRole.OWNER }))).toBe(
      true,
    );
  });

  it('denies access when the user role is not in the required list', () => {
    const guard = buildGuard([StaffRole.MANAGER, StaffRole.OWNER]);

    expect(
      guard.canActivate(buildContext({ role: StaffRole.KITCHEN_STAFF })),
    ).toBe(false);
  });

  it('denies access when there is no authenticated user at all', () => {
    const guard = buildGuard([StaffRole.OWNER]);

    expect(guard.canActivate(buildContext(undefined))).toBe(false);
  });
});
