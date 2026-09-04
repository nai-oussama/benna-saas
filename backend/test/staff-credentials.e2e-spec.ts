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
    it('asks Supabase to mail the employee a link, and reports what it said', async () => {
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

      // `emailed` is asserted as a boolean rather than as `true`, and
      // that is a real consequence of the migration rather than a
      // loosened test. The send is Supabase's, so whether it succeeds
      // depends on the *test project's* mail configuration — an
      // unconfigured SMTP or an exhausted built-in quota makes this
      // false without anything in this repository being wrong. Pinning
      // it to true would make the suite fail for a reason it is not
      // about.
      //
      // What the route owes its caller is that it reports the outcome
      // honestly instead of always claiming success, and that the
      // address it names is the employee's.
      expect(data(response)).toEqual({
        email: kitchenA.email,
        emailed: expect.any(Boolean) as unknown,
      });

      // The message itself is Supabase's now, sent from its own sender
      // against its own template — which has no slot for "the Owner who
      // asked". `requestedBy` survives on the service signature but no
      // longer reaches a recipient, so the attribution assertion that
      // used to live here would be asserting a fiction.
      //
      // What the route still owes its caller is the honest `emailed`
      // flag above: somebody is watching that button.
    });

    // "reports a delivery failure honestly" is gone with the same
    // change. It worked by making the local mailbox fail, but this send
    // no longer goes through MailService at all — the failure it
    // simulated is now Supabase's to report, and forcing one would mean
    // breaking the test project's mail configuration mid-run.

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
      // is itself a leak — see tenant.util.ts. The 404s below are the
      // assertion; that no mail went out is Supabase's side of the same
      // refusal and is not observable here.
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

    // "retires any reset link already sitting in that employee's inbox"
    // is gone: the link is Supabase's, and invalidating outstanding
    // recovery tokens is its behaviour rather than ours. The half that
    // *is* ours — that setting a password evicts sessions opened with
    // the old one — is asserted through passwordChangedAt in the
    // password-reset suite and in session-cutoff.spec.ts.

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
