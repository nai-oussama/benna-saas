import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { StaffRole } from '@prisma/client';
import { SubscriptionsService } from '../../subscriptions/subscriptions.service';
import { SafeUser } from '../../users/safe-user';
import { SubscriptionRequiredException } from '../exceptions/subscription-required.exception';
import { SubscriptionGuard } from './subscription.guard';

function buildUser(overrides: Partial<SafeUser> = {}): SafeUser {
  return {
    id: 'user-1',
    restaurantId: 'restaurant-1',
    email: 'owner@example.test',
    name: 'Owner',
    role: StaffRole.OWNER,
    emailVerifiedAt: new Date(),
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function buildContext(user?: SafeUser): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
    getHandler: () => undefined,
    getClass: () => undefined,
  } as unknown as ExecutionContext;
}

function buildGuard(options: { allowed?: boolean; entitled?: boolean } = {}) {
  const reflector = {
    getAllAndOverride: jest.fn().mockReturnValue(options.allowed ?? false),
  } as unknown as Reflector;

  const assertEntitled = jest.fn(() =>
    options.entitled === false
      ? Promise.reject(new SubscriptionRequiredException('expired'))
      : Promise.resolve(),
  );

  const guard = new SubscriptionGuard(reflector, {
    assertEntitled,
  } as unknown as SubscriptionsService);

  return { guard, assertEntitled };
}

describe('SubscriptionGuard', () => {
  it('lets an entitled restaurant through', async () => {
    const { guard, assertEntitled } = buildGuard({ entitled: true });

    await expect(guard.canActivate(buildContext(buildUser()))).resolves.toBe(
      true,
    );
    expect(assertEntitled).toHaveBeenCalledWith('restaurant-1');
  });

  it('refuses a lapsed one with the 402 the frontend can act on', async () => {
    const { guard } = buildGuard({ entitled: false });

    await expect(guard.canActivate(buildContext(buildUser()))).rejects.toThrow(
      SubscriptionRequiredException,
    );
  });

  it('skips routes that opted out — billing must be reachable while expired', async () => {
    const { guard, assertEntitled } = buildGuard({
      allowed: true,
      entitled: false,
    });

    await expect(guard.canActivate(buildContext(buildUser()))).resolves.toBe(
      true,
    );
    expect(assertEntitled).not.toHaveBeenCalled();
  });

  it('ignores requests with no staff user', async () => {
    // Public routes and customer-session routes: there is no
    // restaurantId on the request to check, and the customer surface is
    // gated where the restaurant is actually known (QR scan, order
    // creation).
    const { guard, assertEntitled } = buildGuard({ entitled: false });

    await expect(guard.canActivate(buildContext(undefined))).resolves.toBe(
      true,
    );
    expect(assertEntitled).not.toHaveBeenCalled();
  });

  it('lets SYSTEM_ADMIN through — it has no restaurant, and it is who fixes billing', async () => {
    const { guard, assertEntitled } = buildGuard({ entitled: false });
    const admin = buildUser({
      role: StaffRole.SYSTEM_ADMIN,
      restaurantId: null,
    });

    await expect(guard.canActivate(buildContext(admin))).resolves.toBe(true);
    expect(assertEntitled).not.toHaveBeenCalled();
  });
});
