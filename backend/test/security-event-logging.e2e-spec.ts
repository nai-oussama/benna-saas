import { INestApplication, Logger } from '@nestjs/common';
import { StaffRole } from '@prisma/client';
import request from 'supertest';
import { App } from 'supertest/types';
import { createTestPrismaClient } from './utils/prisma-client';
import { createTestApp } from './utils/test-app';
import { data } from './utils/response';
import {
  seedTenant,
  teardownTenant,
  TENANT_FIXTURE_PASSWORD,
  TenantFixture,
} from './utils/tenant-fixtures';

/**
 * An attack that leaves no trace is one nobody responds to. Before these
 * events existed the entire record of a failed sign-in was
 * "POST /api/v1/auth/login -> 401" — no address, no source — so
 * credential stuffing against one Owner and a room full of staff
 * mistyping their passwords produced the same log.
 */
describe('Security event logging (e2e)', () => {
  let app: INestApplication<App>;
  const prisma = createTestPrismaClient();
  let tenant: TenantFixture;
  let lines: string[];
  let spies: jest.SpyInstance[];

  beforeAll(async () => {
    app = await createTestApp({ throttling: false });
    tenant = await seedTenant(prisma, `audit-${Date.now()}`, StaffRole.OWNER);
  });

  afterAll(async () => {
    await teardownTenant(prisma, tenant);
    await app.close();
    await prisma.$disconnect();
  });

  beforeEach(() => {
    lines = [];
    const capture = (...args: unknown[]) => {
      lines.push(args.map(String).join(' '));
    };
    spies = [
      jest.spyOn(Logger.prototype, 'warn').mockImplementation(capture),
      jest.spyOn(Logger.prototype, 'log').mockImplementation(capture),
      jest.spyOn(Logger.prototype, 'error').mockImplementation(capture),
    ];
  });

  afterEach(() => {
    spies.forEach((spy) => spy.mockRestore());
  });

  const logged = () => lines.join('\n');

  it('records a failed login with the account that was tried', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: tenant.user.email, password: 'wrong-password-guess' })
      .expect(401);

    expect(logged()).toContain('Login failed');
    expect(logged()).toContain(tenant.user.email);
  });

  it('never writes the attempted password to the log', async () => {
    const secret = 'Unmistakeable-Password-Value-9137';

    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: tenant.user.email, password: secret })
      .expect(401);

    expect(logged()).not.toContain(secret);
  });

  it('records a failed login for an address that does not exist', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'nobody@example.test', password: 'x'.repeat(12) })
      .expect(401);

    // Same event either way — the log distinguishes the attempt, not the
    // account's existence, which the response deliberately never reveals.
    expect(logged()).toContain('Login failed');
    expect(logged()).toContain('nobody@example.test');
  });

  it('records a successful login, so a stopped attack is distinguishable from a successful one', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: tenant.user.email, password: TENANT_FIXTURE_PASSWORD })
      .expect(200);

    expect(logged()).toContain('Login succeeded');
    expect(logged()).toContain(`user=${tenant.user.id}`);
  });

  it('records session revocation, so the 401s that follow read as intended', async () => {
    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: tenant.user.email, password: TENANT_FIXTURE_PASSWORD })
      .expect(200);
    const token = data<{ accessToken: string }>(login).accessToken;

    await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${token}`)
      .expect(204);

    expect(logged()).toContain('Sessions revoked');
    expect(logged()).toContain(`user=${tenant.user.id}`);
  });

  it('records a cross-tenant probe that the response deliberately hides', async () => {
    const other = await seedTenant(prisma, `audit-other-${Date.now()}`);

    try {
      const login = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email: tenant.user.email, password: TENANT_FIXTURE_PASSWORD })
        .expect(200);
      const token = data<{ accessToken: string }>(login).accessToken;

      lines = [];

      // A 404 to the caller, indistinguishable from a mistyped id.
      await request(app.getHttpServer())
        .get(`/api/v1/restaurants/${other.restaurant.id}/orders`)
        .set('Authorization', `Bearer ${token}`)
        .expect(404);

      expect(logged()).toContain('Tenant access denied');
      expect(logged()).toContain(`user=${tenant.user.id}`);
      expect(logged()).toContain(`requested=${other.restaurant.id}`);
    } finally {
      await teardownTenant(prisma, other);
    }
  });

  it('attributes a rejected request to a caller and a source address', async () => {
    await request(app.getHttpServer())
      .get(`/api/v1/restaurants/${tenant.restaurant.id}/orders`)
      .expect(401);

    // The filter line now carries who and from where, not just what.
    expect(logged()).toMatch(/-> 401/);
    expect(logged()).toContain('ip=');
    expect(logged()).toContain('actor=anonymous');
  });
});
