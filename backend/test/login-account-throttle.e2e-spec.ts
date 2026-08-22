import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { createTestPrismaClient } from './utils/prisma-client';
import { createTestApp } from './utils/test-app';
import {
  seedTenant,
  teardownTenant,
  TENANT_FIXTURE_PASSWORD,
  TenantFixture,
} from './utils/tenant-fixtures';

/**
 * The per-IP budget on /auth/login is the control for one person at one
 * browser. It is not a control against credential stuffing, because a
 * run spread over a botnet never spends any single IP's allowance —
 * every request arrives from a fresh address while one account absorbs
 * all of the guessing.
 *
 * These cover the other axis: the budget keyed to the account, which is
 * the thing actually under attack.
 */
describe('Login per-account throttling (e2e)', () => {
  let app: INestApplication<App>;
  const prisma = createTestPrismaClient();
  let tenant: TenantFixture;

  // Makes X-Forwarded-For decide `req.ip`, so the guesses below look
  // like a botnet rather than one very busy client. This is the same
  // switch a real deployment sets behind its load balancer — see
  // TRUST_PROXY in configuration.ts.
  const previousTrustProxy = process.env.TRUST_PROXY;

  beforeAll(async () => {
    process.env.TRUST_PROXY = '1';
    // Throttling deliberately left ON — it is the subject here.
    app = await createTestApp();
    tenant = await seedTenant(prisma, `login-throttle-${Date.now()}`);
  });

  afterAll(async () => {
    await teardownTenant(prisma, tenant);
    await app.close();
    await prisma.$disconnect();
    process.env.TRUST_PROXY = previousTrustProxy;
  });

  /**
   * A guess from a *different* source address each time. `X-Forwarded-For`
   * is what the per-IP throttler keys on behind a proxy, so varying it is
   * how a botnet looks from the application's side.
   */
  function guessFrom(ip: string, email: string) {
    return request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('X-Forwarded-For', ip)
      .send({ email, password: 'definitely-not-the-password' });
  }

  it('stops a distributed run against one account, despite every request coming from a new IP', async () => {
    const statuses: number[] = [];

    // Twelve guesses, twelve different addresses. Per-IP alone would
    // allow every one of them.
    for (let attempt = 0; attempt < 12; attempt += 1) {
      const response = await guessFrom(
        `203.0.113.${attempt + 1}`,
        tenant.user.email,
      );
      statuses.push(response.status);
    }

    // The account budget is 10/minute, so the first ten are ordinary
    // failed logins and the rest are refused outright.
    expect(statuses.slice(0, 10)).toEqual(Array(10).fill(401));
    expect(statuses.slice(10)).toEqual([429, 429]);
  });

  it('is keyed to the account, so a different address is unaffected', async () => {
    // Same source IP as the run above would be exhausted; a fresh one
    // proves the refusal above was the account budget, not the IP one.
    const response = await guessFrom(
      '203.0.113.200',
      'someone-else@example.test',
    );

    expect(response.status).toBe(401);
  });

  it('cannot be dodged by changing the casing or padding of the address', async () => {
    const response = await guessFrom(
      '203.0.113.201',
      `  ${tenant.user.email.toUpperCase()}  `,
    );

    expect(response.status).toBe(429);
  });

  it('refuses the throttled account without spending a bcrypt round or leaking whether it exists', async () => {
    // A 429 for a real address and a 429 for an invented one are
    // indistinguishable, so the throttle cannot become the enumeration
    // oracle that the 401 path is careful not to be.
    const real = await guessFrom('203.0.113.202', tenant.user.email);
    expect(real.status).toBe(429);

    const invented = 'no-such-account@example.test';
    for (let attempt = 0; attempt < 11; attempt += 1) {
      await guessFrom(`198.51.100.${attempt + 1}`, invented);
    }
    const fake = await guessFrom('198.51.100.50', invented);

    expect(fake.status).toBe(429);
    // Identical but for the clock: same status, same error, same message.
    const withoutTimestamp = (body: Record<string, unknown>) => {
      const rest = { ...body };
      delete rest.timestamp;
      return rest;
    };
    expect(withoutTimestamp(fake.body as Record<string, unknown>)).toEqual(
      withoutTimestamp(real.body as Record<string, unknown>),
    );
  });

  it('still lets the real password through on an account that is not being attacked', async () => {
    const fresh = await seedTenant(prisma, `login-ok-${Date.now()}`);

    try {
      await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .set('X-Forwarded-For', '198.51.100.240')
        .send({ email: fresh.user.email, password: TENANT_FIXTURE_PASSWORD })
        .expect(200);
    } finally {
      await teardownTenant(prisma, fresh);
    }
  });
});
