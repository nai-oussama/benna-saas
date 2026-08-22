import { BadRequestException } from '@nestjs/common';
import { AuthToken, AuthTokenType } from '@prisma/client';
import { createHash } from 'node:crypto';
import { PrismaService } from '../database';
import { AuthTokensService } from './auth-tokens.service';

describe('AuthTokensService', () => {
  interface Harness {
    service: AuthTokensService;
    authToken: {
      findUnique: jest.Mock;
      create: jest.Mock;
      updateMany: jest.Mock;
    };
    transaction: jest.Mock;
  }

  function buildService(found: AuthToken | null): Harness {
    const authToken = {
      findUnique: jest.fn().mockResolvedValue(found),
      create: jest.fn().mockReturnValue('create-op'),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    };
    // $transaction takes an array of prepared operations here, so the
    // mock just resolves them — the point of the assertions below is
    // *which* operations were prepared, not Prisma's batching.
    const transaction = jest.fn().mockResolvedValue([]);

    return {
      service: new AuthTokensService({
        authToken,
        $transaction: transaction,
      } as unknown as PrismaService),
      authToken,
      transaction,
    };
  }

  function tokenRow(overrides: Partial<AuthToken> = {}): AuthToken {
    return {
      id: 'token-1',
      userId: 'user-1',
      type: AuthTokenType.PASSWORD_RESET,
      tokenHash: 'irrelevant — lookups are mocked',
      expiresAt: new Date(Date.now() + 60_000),
      usedAt: null,
      createdAt: new Date(),
      ...overrides,
    };
  }

  describe('issue', () => {
    it('returns a token that is never stored in the clear', async () => {
      const { service, authToken } = buildService(null);

      const { token } = await service.issue(
        'user-1',
        AuthTokenType.PASSWORD_RESET,
        60_000,
      );

      expect(token.length).toBeGreaterThan(20);

      const [{ data: stored }] = authToken.create.mock.calls[0] as [
        { data: { tokenHash: string } },
      ];
      expect(stored.tokenHash).not.toBe(token);
      expect(stored.tokenHash).toBe(
        createHash('sha256').update(token).digest('hex'),
      );
    });

    it('retires the user’s outstanding links of the same type', async () => {
      const { service, authToken } = buildService(null);

      await service.issue('user-1', AuthTokenType.PASSWORD_RESET, 60_000);

      expect(authToken.updateMany).toHaveBeenCalledWith({
        where: {
          userId: 'user-1',
          type: AuthTokenType.PASSWORD_RESET,
          usedAt: null,
        },
        data: { usedAt: expect.any(Date) as unknown },
      });
    });

    it('issues two different tokens for two calls', async () => {
      const { service } = buildService(null);

      const first = await service.issue(
        'user-1',
        AuthTokenType.EMAIL_VERIFICATION,
        60_000,
      );
      const second = await service.issue(
        'user-1',
        AuthTokenType.EMAIL_VERIFICATION,
        60_000,
      );

      expect(first.token).not.toBe(second.token);
    });
  });

  describe('consume', () => {
    it('returns the owner and marks the token used', async () => {
      const { service, authToken } = buildService(tokenRow());

      const userId = await service.consume('raw', AuthTokenType.PASSWORD_RESET);

      expect(userId).toBe('user-1');
      expect(authToken.updateMany).toHaveBeenCalledWith({
        where: { id: 'token-1', usedAt: null },
        data: { usedAt: expect.any(Date) as unknown },
      });
    });

    it('looks the token up by digest, never by its raw value', async () => {
      const { service, authToken } = buildService(tokenRow());

      await service.consume('raw', AuthTokenType.PASSWORD_RESET);

      expect(authToken.findUnique).toHaveBeenCalledWith({
        where: {
          tokenHash: createHash('sha256').update('raw').digest('hex'),
        },
      });
    });

    it('rejects an unknown token', async () => {
      const { service } = buildService(null);

      await expect(
        service.consume('raw', AuthTokenType.PASSWORD_RESET),
      ).rejects.toThrow(BadRequestException);
    });

    // The two link types are the same shape of secret, and a
    // verification link goes to an address nobody has proved yet — so
    // redeeming one as a password reset would be a straight escalation.
    it('refuses to redeem a verification token as a password reset', async () => {
      const { service, authToken } = buildService(
        tokenRow({ type: AuthTokenType.EMAIL_VERIFICATION }),
      );

      await expect(
        service.consume('raw', AuthTokenType.PASSWORD_RESET),
      ).rejects.toThrow('This link is not valid. Request a new one.');
      expect(authToken.updateMany).not.toHaveBeenCalled();
    });

    it('rejects a token that has already been used', async () => {
      const { service } = buildService(tokenRow({ usedAt: new Date() }));

      await expect(
        service.consume('raw', AuthTokenType.PASSWORD_RESET),
      ).rejects.toThrow('already been used');
    });

    it('rejects an expired token', async () => {
      const { service } = buildService(
        tokenRow({ expiresAt: new Date(Date.now() - 1) }),
      );

      await expect(
        service.consume('raw', AuthTokenType.PASSWORD_RESET),
      ).rejects.toThrow('expired');
    });

    // Two clicks landing at once: the conditional UPDATE settles it, and
    // the loser must be told no rather than both being let through.
    it('rejects the loser of a race for the same token', async () => {
      const { service, authToken } = buildService(tokenRow());
      authToken.updateMany.mockResolvedValue({ count: 0 });

      await expect(
        service.consume('raw', AuthTokenType.PASSWORD_RESET),
      ).rejects.toThrow('already been used');
    });
  });
});
