import { INestApplication } from '@nestjs/common';
import { StaffRole } from '@prisma/client';
import request from 'supertest';
import { App } from 'supertest/types';
import { data, errorMessage, session } from './utils/response';
import { createTestPrismaClient } from './utils/prisma-client';
import { createTestApp } from './utils/test-app';
import {
  FixtureUser,
  TENANT_FIXTURE_PASSWORD,
  TenantFixture,
  seedAdditionalUser,
  seedTenant,
  teardownTenant,
} from './utils/tenant-fixtures';

/**
 * "Sign in as" — an Owner opening a session on one of their staff
 * accounts without its password.
 *
 * This is the sharpest thing in the API, so the suite is mostly about
 * what it must *not* do: it must not confer the Owner's permissions on
 * the borrowed session, must not be reachable by a Manager, must not
 * chain, and must not cross a tenant boundary. The one positive case is
 * that the token works and is honestly labelled.
 *
 * Requires a reachable Postgres with migrations applied.
 */
describe('Staff impersonation (e2e)', () => {
  let app: INestApplication<App>;
  const prisma = createTestPrismaClient();

  let tenantA: TenantFixture;
  let tenantB: TenantFixture;
  let managerA: FixtureUser;
  let kitchenA: FixtureUser;

  let ownerTokenA: string;
  let managerTokenA: string;
  /** Minted by the impersonate endpoint, not by a login. */
  let borrowedKitchenToken: string;

  async function login(email: string, password: string): Promise<string> {
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password })
      .expect(200);

    return session(response).accessToken;
  }

  function impersonateUrl(restaurantId: string, userId: string): string {
    return `/api/v1/restaurants/${restaurantId}/staff/${userId}/impersonate`;
  }

  beforeAll(async () => {
    app = await createTestApp();

    tenantA = await seedTenant(prisma, 'ImpA', StaffRole.OWNER);
    tenantB = await seedTenant(prisma, 'ImpB', StaffRole.OWNER);
    managerA = await seedAdditionalUser(
      prisma,
      tenantA.restaurant.id,
      'ImpA',
      StaffRole.MANAGER,
    );
    kitchenA = await seedAdditionalUser(
      prisma,
      tenantA.restaurant.id,
      'ImpA',
      StaffRole.KITCHEN_STAFF,
    );

    ownerTokenA = await login(tenantA.user.email, TENANT_FIXTURE_PASSWORD);
    managerTokenA = await login(managerA.email, TENANT_FIXTURE_PASSWORD);
  });

  afterAll(async () => {
    await teardownTenant(prisma, tenantA);
    await teardownTenant(prisma, tenantB);
    await prisma.$disconnect();
    await app.close();
  });

  describe('opening a borrowed session', () => {
    it('hands the Owner a working token for the employee’s account', async () => {
      const response = await request(app.getHttpServer())
        .post(impersonateUrl(tenantA.restaurant.id, kitchenA.id))
        .set('Authorization', `Bearer ${ownerTokenA}`)
        .expect(200);

      const body = session(response);
      expect(body.user).toMatchObject({
        id: kitchenA.id,
        role: StaffRole.KITCHEN_STAFF,
      });

      borrowedKitchenToken = body.accessToken;
    });

    it('says whose session it is, and who is really behind it', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${borrowedKitchenToken}`)
        .expect(200);

      // The dashboard keeps a banner up off exactly this field; without
      // it there is no way to tell a borrowed session from a real one.
      expect(data(response)).toMatchObject({
        id: kitchenA.id,
        role: StaffRole.KITCHEN_STAFF,
        impersonatedBy: tenantA.user.id,
      });
    });

    it('leaves the Owner’s own session untouched', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${ownerTokenA}`)
        .expect(200);

      expect(data(response)).toMatchObject({
        id: tenantA.user.id,
        role: StaffRole.OWNER,
        impersonatedBy: null,
      });
    });
  });

  describe('what the borrowed session can do', () => {
    it('grants the target’s permissions and no more', async () => {
      // Kitchen Staff are kept out of employee management entirely, and
      // borrowing the account must not smuggle the Owner's reach in with
      // it. This is the assertion that makes impersonation safe to ship.
      await request(app.getHttpServer())
        .get(`/api/v1/restaurants/${tenantA.restaurant.id}/staff`)
        .set('Authorization', `Bearer ${borrowedKitchenToken}`)
        .expect(403);
    });

    it('cannot open a further borrowed session', async () => {
      await request(app.getHttpServer())
        .post(impersonateUrl(tenantA.restaurant.id, managerA.id))
        .set('Authorization', `Bearer ${borrowedKitchenToken}`)
        .expect(403);
    });
  });

  describe('who may do it', () => {
    it('refuses a Manager, who may reset a Server but not become one', async () => {
      await request(app.getHttpServer())
        .post(impersonateUrl(tenantA.restaurant.id, kitchenA.id))
        .set('Authorization', `Bearer ${managerTokenA}`)
        .expect(403);
    });

    it('refuses to impersonate an Owner', async () => {
      const response = await request(app.getHttpServer())
        .post(impersonateUrl(tenantA.restaurant.id, tenantA.user.id))
        .set('Authorization', `Bearer ${ownerTokenA}`)
        .expect(403);

      expect(errorMessage(response)).toContain('can be managed here');
    });

    it('rejects an unauthenticated caller', async () => {
      await request(app.getHttpServer())
        .post(impersonateUrl(tenantA.restaurant.id, kitchenA.id))
        .expect(401);
    });
  });

  describe('tenant boundaries', () => {
    it('will not open a session on another restaurant’s staff', async () => {
      await request(app.getHttpServer())
        .post(impersonateUrl(tenantB.restaurant.id, tenantB.user.id))
        .set('Authorization', `Bearer ${ownerTokenA}`)
        .expect(404);
    });

    it('will not accept another restaurant’s staff id under its own restaurantId', async () => {
      await request(app.getHttpServer())
        .post(impersonateUrl(tenantA.restaurant.id, tenantB.user.id))
        .set('Authorization', `Bearer ${ownerTokenA}`)
        .expect(404);
    });
  });

  describe('chaining', () => {
    /**
     * No borrowed session can impersonate, and over HTTP the reason is
     * structural rather than the explicit guard in AuthService.
     *
     * Only OWNER may call this route (@Roles) — SYSTEM_ADMIN lost it
     * when platform administration became read-only over staff accounts
     * — and an Owner may not be impersonated (assertCanManageRole allows
     * only MANAGER, SERVER and KITCHEN_STAFF as targets). So a borrowed
     * session always carries a role that @Roles rejects first, and
     * AuthService's `impersonatedBy` check is defence in depth against a
     * future widening of either list — reachable in unit tests
     * (auth.service.spec.ts) but not from outside.
     *
     * Asserted as "is refused", not "is refused by layer X", so the test
     * keeps passing if the layers are ever reordered, and starts failing
     * the moment nothing refuses it at all.
     */
    it('blocks the most privileged borrowed session available from impersonating', async () => {
      const borrowed = await request(app.getHttpServer())
        .post(impersonateUrl(tenantA.restaurant.id, managerA.id))
        .set('Authorization', `Bearer ${ownerTokenA}`)
        .expect(200);

      const borrowedManagerToken = session(borrowed).accessToken;

      // Sanity: this borrowed session is genuinely usable and does carry
      // real Manager authority, so the 403 below is a refusal to chain
      // rather than a dead or powerless token.
      await request(app.getHttpServer())
        .get(`/api/v1/restaurants/${tenantA.restaurant.id}/staff`)
        .set('Authorization', `Bearer ${borrowedManagerToken}`)
        .expect(200);

      await request(app.getHttpServer())
        .post(impersonateUrl(tenantA.restaurant.id, kitchenA.id))
        .set('Authorization', `Bearer ${borrowedManagerToken}`)
        .expect(403);
    });
  });
});
