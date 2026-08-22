import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { StaffRole } from '@prisma/client';
import { EmailNotVerifiedException } from '../exceptions/email-not-verified.exception';
import { SafeUser } from '../../users/safe-user';
import { EmailVerifiedGuard } from './email-verified.guard';

describe('EmailVerifiedGuard', () => {
  const verified: SafeUser = {
    id: 'user-1',
    restaurantId: 'restaurant-1',
    email: 'manager@example.test',
    name: 'Test Manager',
    role: StaffRole.MANAGER,
    emailVerifiedAt: new Date('2026-01-02'),
    createdAt: new Date('2026-01-01'),
    updatedAt: new Date('2026-01-01'),
  };
  const unverified: SafeUser = { ...verified, emailVerifiedAt: null };

  function contextFor(user?: SafeUser): ExecutionContext {
    return {
      switchToHttp: () => ({ getRequest: () => ({ user }) }),
      getHandler: () => jest.fn(),
      getClass: () => jest.fn(),
    } as unknown as ExecutionContext;
  }

  function buildGuard(allowUnverified = false): EmailVerifiedGuard {
    const reflector = {
      getAllAndOverride: jest.fn().mockReturnValue(allowUnverified),
    } as unknown as Reflector;

    return new EmailVerifiedGuard(reflector);
  }

  it('lets a verified staff user through', () => {
    expect(buildGuard().canActivate(contextFor(verified))).toBe(true);
  });

  it('refuses an unverified staff user', () => {
    expect(() => buildGuard().canActivate(contextFor(unverified))).toThrow(
      EmailNotVerifiedException,
    );
  });

  it('refuses with a 403, not a 401 — the token is fine, the account is not', () => {
    try {
      buildGuard().canActivate(contextFor(unverified));
      throw new Error('expected the guard to throw');
    } catch (error) {
      expect((error as EmailNotVerifiedException).getStatus()).toBe(403);
    }
  });

  it('honours @AllowUnverified() so a stuck account can still be told why', () => {
    expect(buildGuard(true).canActivate(contextFor(unverified))).toBe(true);
  });

  it('ignores requests with no staff user at all', () => {
    // A @Public() route, or a customer authenticated by session cookie.
    // JwtAuthGuard has already ruled on whether that was allowed; this
    // guard must not turn every public endpoint into a 403.
    expect(buildGuard().canActivate(contextFor(undefined))).toBe(true);
  });
});
