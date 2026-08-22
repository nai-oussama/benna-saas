import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { createTestPrismaClient } from './utils/prisma-client';
import { createTestApp } from './utils/test-app';
import {
  seedTenant,
  teardownTenant,
  TenantFixture,
} from './utils/tenant-fixtures';

/**
 * Login must not reveal whether an address has an account — not in the
 * status code, not in the body, and not in how long it takes.
 *
 * The last one is the easiest to reintroduce by accident: writing the
 * check as `!user || !(await compare(...))` short-circuits, skipping
 * bcrypt entirely when there is no user. Measured on this codebase that
 * was 8ms against 419ms, a 51x tell that no amount of careful wording in
 * the error message can hide.
 */
describe('Login account enumeration (e2e)', () => {
  let app: INestApplication<App>;
  const prisma = createTestPrismaClient();
  let tenant: TenantFixture;

  beforeAll(async () => {
    // Throttling off: this suite issues more logins than a human would,
    // and the budgets are asserted in login-account-throttle.e2e-spec.
    app = await createTestApp({ throttling: false });
    tenant = await seedTenant(prisma, `enum-${Date.now()}`);
  });

  afterAll(async () => {
    await teardownTenant(prisma, tenant);
    await app.close();
    await prisma.$disconnect();
  });

  function login(email: string) {
    return request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: 'wrong-password-guess' });
  }

  it('answers identically for a real address and an unknown one', async () => {
    const real = await login(tenant.user.email);
    const unknown = await login('definitely-nobody@example.test');

    expect(real.status).toBe(401);
    expect(unknown.status).toBe(401);

    const message = (body: Record<string, unknown>) => body.message;
    expect(message(unknown.body as Record<string, unknown>)).toEqual(
      message(real.body as Record<string, unknown>),
    );
  });

  it('takes indistinguishable time for a real address and an unknown one', async () => {
    async function timeOf(email: string): Promise<number> {
      const started = process.hrtime.bigint();
      await login(email);
      return Number(process.hrtime.bigint() - started) / 1e6;
    }

    // Warm up: first request pays connection and JIT costs that have
    // nothing to do with the branch under test.
    await timeOf(tenant.user.email);
    await timeOf('warmup@example.test');

    const real: number[] = [];
    const unknown: number[] = [];
    for (let round = 0; round < 5; round += 1) {
      real.push(await timeOf(tenant.user.email));
      unknown.push(await timeOf(`nobody-${round}@example.test`));
    }

    // Medians, not means: one scheduler hiccup should not decide this.
    const median = (values: number[]) =>
      [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

    const ratio = median(real) / median(unknown);

    // A deliberately loose band. The regression this guards against is
    // ~50x, so anything inside 0.4–2.5x is comfortably "no signal" while
    // leaving room for a loaded CI box to be noisy without failing.
    expect(ratio).toBeGreaterThan(0.4);
    expect(ratio).toBeLessThan(2.5);
  });
});
