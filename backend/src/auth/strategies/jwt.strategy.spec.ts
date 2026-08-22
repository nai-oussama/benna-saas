import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { StaffRole, User } from '@prisma/client';
import { AppConfig } from '../../config/configuration';
import { UsersService } from '../../users/users.service';
import { JwtPayload } from './jwt.strategy';
import { JwtStrategy } from './jwt.strategy';

describe('JwtStrategy', () => {
  const now = new Date('2026-08-17T12:00:00.000Z');

  function buildUser(overrides: Partial<User> = {}): User {
    return {
      id: 'user-1',
      restaurantId: 'restaurant-1',
      email: 'server@example.test',
      passwordHash: 'irrelevant',
      name: 'Test Server',
      role: StaffRole.SERVER,
      roleSlot: null,
      emailVerifiedAt: null,
      passwordChangedAt: null,
      sessionsRevokedAt: null,
      createdAt: now,
      updatedAt: now,
      ...overrides,
    };
  }

  function buildStrategy(found: User | null): JwtStrategy {
    const configService = {
      get: jest.fn().mockReturnValue('a'.repeat(32)),
    } as unknown as ConfigService<AppConfig, true>;
    const usersService = {
      findById: jest.fn().mockResolvedValue(found),
    } as unknown as UsersService;

    return new JwtStrategy(configService, usersService);
  }

  function payload(overrides: Partial<JwtPayload> = {}): JwtPayload {
    return {
      sub: 'user-1',
      restaurantId: 'restaurant-1',
      role: StaffRole.SERVER,
      iat: Math.floor(now.getTime() / 1000),
      ...overrides,
    };
  }

  it('rejects a token whose user no longer exists', async () => {
    const strategy = buildStrategy(null);

    await expect(strategy.validate(payload())).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('returns the user with impersonatedBy null for an ordinary token', async () => {
    const strategy = buildStrategy(buildUser());

    const result = await strategy.validate(payload());

    expect(result).toMatchObject({ id: 'user-1', impersonatedBy: null });
    expect(result).not.toHaveProperty('passwordHash');
  });

  it('surfaces the actor behind a "sign in as" token', async () => {
    const strategy = buildStrategy(buildUser());

    const result = await strategy.validate(payload({ act: 'owner-1' }));

    expect(result.impersonatedBy).toBe('owner-1');
  });

  describe('password-change invalidation', () => {
    it('rejects a token issued before the password was changed', async () => {
      const strategy = buildStrategy(
        buildUser({ passwordChangedAt: new Date(now.getTime() + 60_000) }),
      );

      await expect(strategy.validate(payload())).rejects.toThrow(
        'Your password was changed. Please sign in again.',
      );
    });

    it('accepts a token issued after the password was changed', async () => {
      const strategy = buildStrategy(
        buildUser({ passwordChangedAt: new Date(now.getTime() - 60_000) }),
      );

      await expect(strategy.validate(payload())).resolves.toMatchObject({
        id: 'user-1',
      });
    });

    // The token handed back by the reset itself: `iat` truncates to the
    // second, so it lands just *before* the millisecond-precise change
    // that produced it. Rejecting it would sign the user out of the
    // session they just created.
    it('accepts a token issued in the same second as the change', async () => {
      const strategy = buildStrategy(
        buildUser({ passwordChangedAt: new Date(now.getTime() + 500) }),
      );

      await expect(strategy.validate(payload())).resolves.toMatchObject({
        id: 'user-1',
      });
    });

    it('leaves every token valid for an account that has never changed its password', async () => {
      const strategy = buildStrategy(buildUser({ passwordChangedAt: null }));

      await expect(
        strategy.validate(payload({ iat: 0 })),
      ).resolves.toMatchObject({ id: 'user-1' });
    });

    it('refuses an undatable token once the account has had a password change', async () => {
      const strategy = buildStrategy(
        buildUser({ passwordChangedAt: new Date(now.getTime() - 60_000) }),
      );

      await expect(
        strategy.validate(payload({ iat: undefined })),
      ).rejects.toThrow(UnauthorizedException);
    });
  });
});
