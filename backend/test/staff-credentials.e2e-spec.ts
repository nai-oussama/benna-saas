import { INestApplication } from '@nestjs/common';
import { StaffRole } from '@prisma/client';
import request from 'supertest';
import { App } from 'supertest/types';
import { TestMailbox } from './utils/mailbox';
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
 * An Owner's authority over the other accounts in their restaurant:
 * mailing a reset link, and setting a password outright
 * (StaffCredentialsController). Impersonation is the third power on that
 * controller and lives in its own suite — see
 * staff-impersonation.e2e-spec.ts — mainly so each gets its own
 * /auth/login throttle budget (5/min per app instance).
 *
 * The authority rule is UsersService.assertCanManageRole, shared with
 * creating and deleting staff: Owners reach Managers, Servers and
 * Kitchen Staff; Managers reach only the floor roles; nobody reaches an
 * Owner or System Admin. An Owner who has lost their own password uses
 * the public forgot-password route like anyone else, and the tests below
 * pin that down — it is the obvious thing to "helpfully" relax.
 *
 * Requires a reachable Postgres with migrations applied.
 */
describe('Staff credentials (e2e)', () => {
  let app: INestApplication<App>;
  const prisma = createTestPrismaClient();
  const mailbox = new TestMailbox();

  let tenantA: TenantFixture;
  let tenantB: TenantFixture;
  let managerA: FixtureUser;
  let kitchenA: FixtureUser;
  let serverA: FixtureUser;

  // Three logins in beforeAll, plus one at the very end to prove a
  // directly-set password works. /auth/login allows 5/min per IP against
  // this app's own store, so there is exactly one spare — cross-tenant
  // isolation is asserted with tenant A's token pointed at tenant B
  // rather than by logging in as tenant B's Owner.
  let ownerTokenA: string;
  let managerTokenA: string;
  let kitchenTokenA: string;

  async function login(email: string, password: string): Promise<string> {
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password })
      .expect(200);

    return session(response).accessToken;
  }

  function credentialsUrl(
    restaurantId: string,
    userId: string,
    suffix: string,
  ): string {
    return `/api/v1/restaurants/${restaurantId}/staff/${userId}${suffix}`;
  }

  beforeAll(async () => {
    app = await createTestApp({ mailbox });

    tenantA = await seedTenant(prisma, 'CredA', StaffRole.OWNER);
    tenantB = await seedTenant(prisma, 'CredB', StaffRole.OWNER);
    managerA = await seedAdditionalUser(
      prisma,
      tenantA.restaurant.id,
      'CredA',
      StaffRole.MANAGER,
    );
    kitchenA = await seedAdditionalUser(
      prisma,
      tenantA.restaurant.id,
      'CredA',
      StaffRole.KITCHEN_STAFF,
    );
    serverA = await seedAdditionalUser(
      prisma,
      tenantA.restaurant.id,
      'CredA',
      StaffRole.SERVER,
    );

    ownerTokenA = await login(tenantA.user.email, TENANT_FIXTURE_PASSWORD);
    managerTokenA = await login(managerA.email, TENANT_FIXTURE_PASSWORD);
    kitchenTokenA = await login(kitchenA.email, TENANT_FIXTURE_PASSWORD);

    mailbox.reset();
  });

  afterAll(async () => {
    await teardownTenant(prisma, tenantA);
    await teardownTenant(prisma, tenantB);
    await prisma.$disconnect();
    await app.close();
  });

  describe('emailing a reset link', () => {
    it('mails the employee a link that names the Owner who sent it', async () => {
      const response = await request(app.getHttpServer())
        .post(
          credentialsUrl(
            tenantA.restaurant.id,
            kitchenA.id,
            '/password-reset-email',
          ),
        )
        .set('Authorization', `Bearer ${ownerTokenA}`)
        .expect(202);

      expect(data(response)).toEqual({
        email: kitchenA.email,
        emailed: true,
      });

      const owner = await prisma.user.findUniqueOrThrow({
        where: { id: tenantA.user.id },
      });
      const sent = mailbox.last('password-reset', kitchenA.email);

      expect(sent).toMatchObject({ to: kitchenA.email, expiresIn: 60 });
      // Named, so the recipient can tell a colleague's action from an
      // attacker's — the reason attribution exists at all. The
      // self-service route deliberately sends this unattributed.
      expect(sent.requestedBy).toBe(owner.name);
    });

    it('reports a delivery failure honestly instead of claiming success', async () => {
      mailbox.failDelivery();

      const response = await request(app.getHttpServer())
        .post(
          credentialsUrl(
            tenantA.restaurant.id,
            serverA.id,
            '/password-reset-email',
          ),
        )
        .set('Authorization', `Bearer ${ownerTokenA}`)
        .expect(202);

      // The link exists and works; it just wasn't posted. Safe to
      // disclose here, unlike on the public route — the caller is
      // already looking at the account, so there is nothing to enumerate.
      expect(data(response)).toEqual({
        email: serverA.email,
        emailed: false,
      });
      expect(mailbox.last('password-reset', serverA.email)).toBeDefined();

      mailbox.resumeDelivery();
    });

    it('lets a Manager reset a Server, but not another Manager', async () => {
      await request(app.getHttpServer())
        .post(
          credentialsUrl(
            tenantA.restaurant.id,
            serverA.id,
            '/password-reset-email',
          ),
        )
        .set('Authorization', `Bearer ${managerTokenA}`)
        .expect(202);

      // Managers supervise the floor roles; letting one reset a peer
      // would make the role self-propagating in the way create/delete
      // already refuses to be.
      await request(app.getHttpServer())
        .post(
          credentialsUrl(
            tenantA.restaurant.id,
            managerA.id,
            '/password-reset-email',
          ),
        )
        .set('Authorization', `Bearer ${managerTokenA}`)
        .expect(403);
    });

    it('refuses to touch an Owner account — even the caller’s own', async () => {
      const response = await request(app.getHttpServer())
        .post(
          credentialsUrl(
            tenantA.restaurant.id,
            tenantA.user.id,
            '/password-reset-email',
          ),
        )
        .set('Authorization', `Bearer ${ownerTokenA}`)
        .expect(403);

      expect(errorMessage(response)).toContain('can be managed here');
    });

    it('keeps Kitchen Staff out entirely', async () => {
      await request(app.getHttpServer())
        .post(
          credentialsUrl(
            tenantA.restaurant.id,
            serverA.id,
            '/password-reset-email',
          ),
        )
        .set('Authorization', `Bearer ${kitchenTokenA}`)
        .expect(403);
    });

    it('rejects an unauthenticated caller', async () => {
      await request(app.getHttpServer())
        .post(
          credentialsUrl(
            tenantA.restaurant.id,
            kitchenA.id,
            '/password-reset-email',
          ),
        )
        .expect(401);
    });
  });

  describe('cross-tenant isolation', () => {
    it('hides another restaurant’s staff behind a 404, not a 403', async () => {
      // Confirming a resource exists in a restaurant you don't belong to
      // is itself a leak — see tenant.util.ts.
      const sent = mailbox.of('password-reset').length;

      await request(app.getHttpServer())
        .post(
          credentialsUrl(
            tenantB.restaurant.id,
            tenantB.user.id,
            '/password-reset-email',
          ),
        )
        .set('Authorization', `Bearer ${ownerTokenA}`)
        .expect(404);

      await request(app.getHttpServer())
        .patch(
          credentialsUrl(tenantB.restaurant.id, tenantB.user.id, '/password'),
        )
        .set('Authorization', `Bearer ${ownerTokenA}`)
        .send({ password: 'Cross-Tenant-Attempt-1!' })
        .expect(404);

      expect(mailbox.of('password-reset')).toHaveLength(sent);
    });

    it('refuses a staff id from another restaurant under the caller’s own restaurantId', async () => {
      // The id is real, the restaurant in the path is the caller's own —
      // the lookup has to be scoped by both or this succeeds.
      await request(app.getHttpServer())
        .patch(
          credentialsUrl(tenantA.restaurant.id, tenantB.user.id, '/password'),
        )
        .set('Authorization', `Bearer ${ownerTokenA}`)
        .send({ password: 'Cross-Tenant-Attempt-2!' })
        .expect(404);
    });
  });

  describe('setting a password directly', () => {
    const newPassword = 'Owner-Chosen-Password-9!';

    it('validates the new password', async () => {
      await request(app.getHttpServer())
        .patch(credentialsUrl(tenantA.restaurant.id, kitchenA.id, '/password'))
        .set('Authorization', `Bearer ${ownerTokenA}`)
        .send({ password: 'short' })
        .expect(400);

      await request(app.getHttpServer())
        .patch(credentialsUrl(tenantA.restaurant.id, kitchenA.id, '/password'))
        .set('Authorization', `Bearer ${ownerTokenA}`)
        .send({})
        .expect(400);
    });

    it('changes the password and evicts the employee’s open session', async () => {
      // The Kitchen Staff session opened in beforeAll is still good.
      await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${kitchenTokenA}`)
        .expect(200);

      // Sessions are evicted by comparing the JWT's second-resolution
      // `iat` against passwordChangedAt, and this suite runs well inside
      // one second — so age the existing token past the boundary first,
      // exactly as a real employee's would be. See
      // auth-password-reset.e2e-spec.ts for the full reasoning.
      await new Promise((resolve) =>
        setTimeout(resolve, 1000 - (Date.now() % 1000) + 50),
      );

      const response = await request(app.getHttpServer())
        .patch(credentialsUrl(tenantA.restaurant.id, kitchenA.id, '/password'))
        .set('Authorization', `Bearer ${ownerTokenA}`)
        .send({ password: newPassword })
        .expect(200);

      expect(data(response)).toMatchObject({ id: kitchenA.id });
      expect(data(response)).not.toHaveProperty('passwordHash');
      // Never published — it is the cutoff deciding which tokens are
      // still honoured (see safe-user.ts).
      expect(data(response)).not.toHaveProperty('passwordChangedAt');

      // Whoever held the old password is the person a reset is usually
      // aimed at; if their session survived, this feature would be
      // theatre.
      await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${kitchenTokenA}`)
        .expect(401);
    });

    it('retires any reset link already sitting in that employee’s inbox', async () => {
      // Otherwise whoever prompted the reset could use the emailed link
      // to set the password back.
      const strandedLink = mailbox.token('password-reset', kitchenA.email);

      await request(app.getHttpServer())
        .post('/api/v1/auth/reset-password')
        .send({ token: strandedLink, password: 'Should-Not-Work-7!' })
        .expect(400);
    });

    it('lets the employee sign in with the password the Owner set', async () => {
      const token = await login(kitchenA.email, newPassword);

      const response = await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(data(response)).toMatchObject({
        id: kitchenA.id,
        role: StaffRole.KITCHEN_STAFF,
      });
    });
  });
});
