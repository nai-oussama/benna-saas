import { INestApplication } from '@nestjs/common';
import { StaffRole } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types';
import { EMAIL_NOT_VERIFIED_CODE } from '../src/common/exceptions/email-not-verified.exception';
import { TestMailbox } from './utils/mailbox';
import { data, errorMessage, session } from './utils/response';
import { createTestPrismaClient } from './utils/prisma-client';
import { confirmTestAuthUser } from './utils/supabase-test-admin';
import {
  TenantFixture,
  seedTenant,
  teardownTenant,
  uniqueTestPhone,
} from './utils/tenant-fixtures';
import { createTestApp } from './utils/test-app';

/**
 * Email verification: the message sent at sign-up, the link it carries,
 * the "send it again" endpoint behind it, and — the point of all of it —
 * the fact that nothing works until the link is clicked.
 *
 * The governing decision is that verification is **mandatory**. A
 * self-service sign-up creates a real account that can do absolutely
 * nothing: no session is issued at registration, login refuses it, and
 * every protected route refuses it a second time even if a token is
 * somehow produced (see EmailVerifiedGuard). Several assertions below
 * exist to pin that down from more than one direction, because a gate
 * that is only enforced in one place is one refactor away from not being
 * enforced at all.
 *
 * The other governing decision is that none of these endpoints may
 * reveal whether an address has an account. Registration, resend and
 * forgot-password are all reachable by a stranger, and all three answer
 * identically for every address. The tests that look redundant with the
 * ones above are usually testing that, not the happy path.
 *
 * Requires a reachable Postgres with migrations applied.
 */
describe('Email verification (e2e)', () => {
  let app: INestApplication<App>;
  const prisma = createTestPrismaClient();
  const mailbox = new TestMailbox();

  // POST /auth/register is throttled to 5/hour per IP,
  // POST /auth/resend-verification to 3/hour, and POST /auth/login to
  // 5/min — all counted against this app instance's own in-memory store.
  // The budget is spent deliberately: two registrations (one fresh, one
  // duplicate), three resends, and a handful of logins. Adding more
  // anywhere makes the suite 429 instead of testing what it means to
  // test.
  const ownerEmail = `verify-owner-${randomUUID().slice(0, 8)}@example.test`;
  const ownerPassword = 'Sup3r-Secret-Test-Password!';

  /** An established, already-verified tenant. Used as the "other" party
   * for the enumeration comparisons, and to prove the gate lets a
   * verified account through. */
  let established: TenantFixture;

  let ownerId: string;
  let restaurantId: string;

  function post(path: string) {
    return request(app.getHttpServer()).post(`/api/v1${path}`);
  }

  /**
   * Sends one resend request from a throwaway app instance.
   *
   * The endpoint is deliberately budgeted at 3/hour per IP, counted
   * against each app instance's own in-memory throttle store, and
   * walking the whole flow honestly needs more resends than that. A
   * fresh instance is a fresh store. The alternative — loosening a
   * production rate limit so the tests fit inside it — would quietly
   * remove the thing the limit is there to do; the limit itself is
   * asserted directly in "rate limiting" below.
   */
  async function resend(address: string): Promise<request.Response> {
    const throwaway = await createTestApp({ mailbox });
    try {
      return await request(throwaway.getHttpServer())
        .post('/api/v1/auth/resend-verification')
        .send({ email: address });
    } finally {
      await throwaway.close();
    }
  }

  beforeAll(async () => {
    app = await createTestApp({ mailbox });
    established = await seedTenant(
      prisma,
      'verify-established',
      StaffRole.OWNER,
    );

    await post('/auth/register')
      .send({
        restaurantName: 'Verification Test Kitchen',
        restaurantPhone: uniqueTestPhone(),
        name: 'Verification Owner',
        email: ownerEmail,
        password: ownerPassword,
      })
      .expect(202);

    const owner = await prisma.user.findUniqueOrThrow({
      where: { email: ownerEmail },
    });
    ownerId = owner.id;
    restaurantId = owner.restaurantId as string;
  });

  afterAll(async () => {
    // The Owner row cascades from the restaurant. Its Supabase identity
    // does not — nothing in Postgres reaches across — so the tenant
    // fixture's teardown is what removes that side.
    await prisma.restaurant.delete({ where: { id: restaurantId } });
    await teardownTenant(prisma, established);
    await prisma.$disconnect();
    await app.close();
  });

  describe('at sign-up', () => {
    // The "exactly one verification link was mailed" assertion is gone:
    // Supabase mints and sends that message from its own sender, so
    // nothing in this process observes it and there is no token to
    // inspect. What registration still owes us is below — an unverified
    // row and no session — and that is unchanged.

    it('creates the account unverified', async () => {
      const stored = await prisma.user.findUniqueOrThrow({
        where: { id: ownerId },
      });

      expect(stored.emailVerifiedAt).toBeNull();
      expect(stored.role).toBe(StaffRole.OWNER);
    });

    it('hands back no session — 202 and an echo of the address, nothing more', async () => {
      const response = await post('/auth/register')
        .send({
          restaurantName: 'Second Kitchen',
          restaurantPhone: uniqueTestPhone(),
          name: 'Second Owner',
          email: `verify-second-${randomUUID().slice(0, 8)}@example.test`,
          password: ownerPassword,
        })
        .expect(202);

      const body = data<Record<string, unknown>>(response);
      expect(body).toHaveProperty('verificationRequired', true);
      expect(body).not.toHaveProperty('accessToken');
      expect(body).not.toHaveProperty('user');
      // Nothing derived from the new row may appear — there may not be
      // a new row (see the duplicate case below).
      expect(body).not.toHaveProperty('id');
      expect(body).not.toHaveProperty('restaurantId');

      // Clean up the tenant this created.
      const created = await prisma.user.findUnique({
        where: { email: body.email as string },
      });
      if (created?.restaurantId) {
        await prisma.restaurant.delete({ where: { id: created.restaurantId } });
      }
    });
  });

  describe('the gate', () => {
    it('refuses to sign the account in, returns no token, and says why', async () => {
      const response = await post('/auth/login')
        .send({ email: ownerEmail, password: ownerPassword })
        .expect(403);

      expect(JSON.stringify(response.body)).not.toContain('accessToken');

      // The sign-in screen branches on this code to offer a resend; a
      // generic 403 would leave it guessing.
      expect((response.body as { error: string }).error).toBe(
        EMAIL_NOT_VERIFIED_CODE,
      );
      expect(errorMessage(response)).toMatch(/confirm your email/i);
    });

    it('still refuses a wrong password with 401, not the verification hint', async () => {
      // Order matters: credentials are checked first, so the 403 never
      // becomes an oracle for "this address exists but is unverified"
      // to someone who doesn't hold the password.
      const response = await post('/auth/login')
        .send({ email: ownerEmail, password: 'not-the-password' })
        .expect(401);

      expect(errorMessage(response)).toBe('Invalid email or password');
    });

    it('lets a verified account sign in normally', async () => {
      const response = await post('/auth/login')
        .send({
          email: established.user.email,
          password: established.user.password,
        })
        .expect(200);

      expect(session(response).accessToken).toEqual(expect.any(String));
    });
  });

  describe('resending', () => {
    it('needs no session', async () => {
      // Unauthenticated on purpose, and this call proves it: requiring a
      // token would make the only route out of the unverified state
      // reachable solely from the state it leads to.
      //
      // That the new link is fresh, and that it retires the previous
      // one, is Supabase's guarantee about its own tokens now — not
      // something this process can observe, and not asserted here.
      await expect(resend(ownerEmail)).resolves.toMatchObject({ status: 202 });
    });

    it('answers 202 for an address with no account at all', async () => {
      const ghost = `ghost-${randomUUID().slice(0, 8)}@example.test`;

      const response = await resend(ghost);

      // Indistinguishable from the known-address case above: same
      // status, same empty body. Delivery is no longer observable from
      // here either way, so the status is what carries the property.
      expect(response.status).toBe(202);
      expect(response.body).not.toHaveProperty('data.sent');
    });

    it('rejects a malformed address before it reaches a lookup', async () => {
      const throwaway = await createTestApp({ mailbox });
      try {
        await request(throwaway.getHttpServer())
          .post('/api/v1/auth/resend-verification')
          .send({ email: 'not-an-email' })
          .expect(400);
        await request(throwaway.getHttpServer())
          .post('/api/v1/auth/resend-verification')
          .send({})
          .expect(400);
      } finally {
        await throwaway.close();
      }
    });

    it('stops after three requests in an hour', async () => {
      // Unauthenticated, takes an arbitrary address, and sends mail to
      // it — so it carries forgot-password's budget rather than a laxer
      // one. Without this the uniform 202 above would be an unlimited
      // oracle, and the endpoint a mail-bombing service.
      const throttled = await createTestApp({ mailbox });
      const statuses: number[] = [];

      try {
        for (let attempt = 0; attempt < 4; attempt += 1) {
          const response = await request(throttled.getHttpServer())
            .post('/api/v1/auth/resend-verification')
            .send({ email: ownerEmail });
          statuses.push(response.status);
        }
      } finally {
        await throttled.close();
      }

      expect(statuses).toEqual([202, 202, 202, 429]);
    });
  });

  /**
   * Redemption itself is gone from this suite.
   *
   * Confirming an address is Supabase's transaction now: it mints the
   * token, mails the link, and redeems it against its own tables. The
   * assertions that used to live here — a 24-hour TTL, single use, "not
   * valid" versus "already used" — were testing `auth_tokens`, a table
   * this migration dropped, through `/auth/verify-email`, an endpoint it
   * removed. Re-expressing them would mean asserting Supabase's
   * behaviour through a link-generation fixture, which is not what this
   * suite is for.
   *
   * What *is* still ours is what happens on either side of that: the row
   * stays unverified until Supabase says otherwise, our copy is brought
   * up to date at the next sign-in, and the guard keeps refusing a
   * perfectly valid token the moment the confirmation goes away.
   */
  describe('once Supabase confirms the address', () => {
    let ownerToken: string;

    beforeAll(async () => {
      // Stands in for the Owner clicking the link. Nothing else changes:
      // our row is still unverified at this point, which is the whole
      // subject of the first test below.
      await confirmTestAuthUser(ownerEmail);

      const response = await post('/auth/login')
        .send({ email: ownerEmail, password: ownerPassword })
        .expect(200);

      ownerToken = session(response).accessToken;
    });

    /**
     * The step that closes the sign-up loop. Supabase records the
     * confirmation in *its* records and nothing tells this database, so
     * without the sync in AuthService.login an Owner who has just proved
     * they own the mailbox would be refused for ever.
     */
    it('opens the gate and brings our copy of the confirmation up to date', async () => {
      const stored = await prisma.user.findUniqueOrThrow({
        where: { id: ownerId },
      });

      expect(stored.emailVerifiedAt).toBeInstanceOf(Date);
      expect(ownerToken).toEqual(expect.any(String));
    });

    it('reaches the protected route that refused it throughout', async () => {
      await request(app.getHttpServer())
        .get(`/api/v1/restaurants/${restaurantId}/staff`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .expect(200);
    });

    /**
     * The second, independent lock. `emailVerifiedAt` is re-read from
     * the row on every request rather than trusted from the token —
     * which is exactly why an account whose confirmation is revoked
     * loses access on its *next request* rather than its next sign-in.
     *
     * The token here is genuine and entirely unexpired; only the row
     * changed underneath it.
     */
    describe('and the confirmation is then revoked', () => {
      beforeAll(async () => {
        await prisma.user.update({
          where: { id: ownerId },
          data: { emailVerifiedAt: null },
        });
      });

      afterAll(async () => {
        await prisma.user.update({
          where: { id: ownerId },
          data: { emailVerifiedAt: new Date() },
        });
      });

      it('refuses a still-valid token on its next request', async () => {
        const response = await request(app.getHttpServer())
          .get(`/api/v1/restaurants/${restaurantId}/staff`)
          .set('Authorization', `Bearer ${ownerToken}`)
          .expect(403);

        expect((response.body as { error: string }).error).toBe(
          EMAIL_NOT_VERIFIED_CODE,
        );
      });

      it('may still read /auth/me, so the client can explain the problem', async () => {
        const response = await request(app.getHttpServer())
          .get('/api/v1/auth/me')
          .set('Authorization', `Bearer ${ownerToken}`)
          .expect(200);

        expect(data(response)).toMatchObject({
          email: ownerEmail,
          emailVerifiedAt: null,
        });
      });
    });
  });
});
