import { ConfigService } from '@nestjs/config';
import { AppConfig } from '../config/configuration';
import { CustomerSessionService } from './customer-session.service';

function buildConfigService(
  overrides: Partial<{ secret: string; ttlSeconds: number; env: string }> = {},
): ConfigService<AppConfig, true> {
  const values = {
    secret: 'a'.repeat(32),
    ttlSeconds: 3600,
    env: 'test',
    ...overrides,
  };

  return {
    get: jest.fn((key: string) => {
      switch (key) {
        case 'customerSession.secret':
          return values.secret;
        case 'customerSession.ttlSeconds':
          return values.ttlSeconds;
        case 'env':
          return values.env;
        default:
          throw new Error(`Unexpected config key requested in test: ${key}`);
      }
    }),
  } as unknown as ConfigService<AppConfig, true>;
}

describe('CustomerSessionService', () => {
  it('round-trips: a signed payload verifies back to the same values', () => {
    const service = new CustomerSessionService(buildConfigService());

    const token = service.sign({
      sessionId: 'session-1',
      restaurantId: 'restaurant-1',
      tableId: 'table-1',
    });
    const payload = service.verify(token);

    expect(payload).toMatchObject({
      sessionId: 'session-1',
      restaurantId: 'restaurant-1',
      tableId: 'table-1',
    });
  });

  it('rejects a token signed with a different secret', () => {
    const serviceA = new CustomerSessionService(
      buildConfigService({ secret: 'a'.repeat(32) }),
    );
    const serviceB = new CustomerSessionService(
      buildConfigService({ secret: 'b'.repeat(32) }),
    );

    const token = serviceA.sign({
      sessionId: 's',
      restaurantId: 'r',
      tableId: 't',
    });

    expect(() => serviceB.verify(token)).toThrow();
  });

  it('rejects an expired token', () => {
    const service = new CustomerSessionService(
      buildConfigService({ ttlSeconds: -1 }),
    );

    const token = service.sign({
      sessionId: 's',
      restaurantId: 'r',
      tableId: 't',
    });

    expect(() => service.verify(token)).toThrow(/expired/i);
  });

  describe('cookieOptions', () => {
    it('uses Lax + non-Secure outside production, so it still works over local HTTP', () => {
      const service = new CustomerSessionService(
        buildConfigService({ env: 'development' }),
      );

      expect(service.cookieOptions).toMatchObject({
        secure: false,
        sameSite: 'lax',
      });
    });

    it('uses None + Secure in production, required for a cross-site frontend/backend', () => {
      const service = new CustomerSessionService(
        buildConfigService({ env: 'production' }),
      );

      expect(service.cookieOptions).toMatchObject({
        secure: true,
        sameSite: 'none',
      });
    });

    it('derives cookie maxAge (ms) from ttlSeconds', () => {
      const service = new CustomerSessionService(
        buildConfigService({ ttlSeconds: 3600 }),
      );

      expect(service.cookieOptions.maxAge).toBe(3_600_000);
    });
  });
});
