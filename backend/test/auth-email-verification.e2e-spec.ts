import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { StaffRole } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types';
import { EMAIL_NOT_VERIFIED_CODE } from '../src/common/exceptions/email-not-verified.exception';
import { TestMailbox } from './utils/mailbox';
import { data, errorMessage, session } from './utils/response';
import { createTestPrismaClient } from './utils/prisma-client';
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
  /** The token from the very first verification email. */
  let firstToken: string;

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
    firstToken = mailbox.token('email-verification', ownerEmail);
  });

  afterAll(async () => {
    // authTokens cascade from the user, which cascades from the
    // restaurant — so this one delete is enough.
    await prisma.restaurant.delete({ where: { id: restaurantId } });
    await teardownTenant(prisma, established);
    await prisma.$disconnect();
    await app.close();
  });

  describe('at sign-up', () => {
    it('mails exactly one verification link, to the address that registered', () => {
      const sent = mailbox.of('email-verification');

      expect(sent).toHaveLength(1);
      expect(sent[0]).toMatchObject({
        to: ownerEmail,
        name: 'Verification Owner',
        expiresIn: 24,
      });
      expect(sent[0].token.length).toBeGreaterThan(20);
    });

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

  /**
   * The gate has two independent locks: login mints no token, and the
   * guard refuses any token that does exist. The first is tested above
   * by its absence, which can only ever be indirect evidence. These
   * tests get hold of a genuine unverified token — by signing one that
   * bypasses login() exactly as a pre-existing session would — and prove
   * the second lock holds on its own.
   */
  describe('a token that predates verification', () => {
    let unverifiedToken: string;

    beforeAll(() => {
      unverifiedToken = app.get(JwtService).sign({
        sub: ownerId,
        restaurantId,
        role: StaffRole.OWNER,
      });
    });

    it('is refused by a protected restaurant route', async () => {
      const response = await request(app.getHttpServer())
        .get(`/api/v1/restaurants/${restaurantId}/staff`)
        .set('Authorization', `Bearer ${unverifiedToken}`)
        .expect(403);

      expect((response.body as { error: string }).error).toBe(
        EMAIL_NOT_VERIFIED_CODE,
      );
    });

    it('is refused on reads and writes alike, across several features', async () => {
      const server = request(app.getHttpServer());
      const auth = `Bearer ${unverifiedToken}`;

      // A representative spread rather than one endpoint: the guard is
      // global, and this is what "global" is supposed to mean.
      await server
        .get(`/api/v1/restaurants/${restaurantId}`)
        .set('Authorization', auth)
        .expect(403);
      await server
        .get(`/api/v1/restaurants/${restaurantId}/tables`)
        .set('Authorization', auth)
        .expect(403);
      await server
        .get(`/api/v1/restaurants/${restaurantId}/orders`)
        .set('Authorization', auth)
        .expect(403);
      await server
        .post(`/api/v1/restaurants/${restaurantId}/tables`)
        .set('Authorization', auth)
        .send({ tableNumber: '99' })
        .expect(403);
      await server
        .patch(`/api/v1/restaurants/${restaurantId}`)
        .set('Authorization', auth)
        .send({ name: 'Renamed By An Unverified Owner' })
        .expect(403);

      // And nothing was actually written.
      const restaurant = await prisma.restaurant.findUniqueOrThrow({
        where: { id: restaurantId },
      });
      expect(restaurant.name).toBe('Verification Test Kitchen');
      expect(await prisma.table.count({ where: { restaurantId } })).toBe(0);
    });

    it('may still read /auth/me, so the client can explain the problem', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${unverifiedToken}`)
        .expect(200);

      expect(data(response)).toMatchObject({
        email: ownerEmail,
        emailVerifiedAt: null,
      });
      expect(data(response)).not.toHaveProperty('passwordHash');
    });
  });

  describe('resending', () => {
    it('needs no session, sends a fresh link, and retires the previous one', async () => {
      // Unauthenticated on purpose, and this call proves it: requiring a
      // token would make the only route out of the unverified state
      // reachable solely from the state it leads to.
      await expect(resend(ownerEmail)).resolves.toMatchObject({ status: 202 });

      const resent = mailbox.last('email-verification', ownerEmail);
      expect(resent.token).not.toBe(firstToken);

      // Two live links would mean the older one keeps working long after
      // the person who asked for a new one assumed it was replaced.
      await post('/auth/verify-email').send({ token: firstToken }).expect(400);
    });

    it('answers 202 for an address with no account at all', async () => {
      const before = mailbox.of('email-verification').length;
      const ghost = `ghost-${randomUUID().slice(0, 8)}@example.test`;

      const response = await resend(ghost);

      // Same status, same empty body, and — the part a status code
      // can't cover — no mail, so a caller watching for a bounce learns
      // nothing either.
      expect(response.status).toBe(202);
      expect(response.body).not.toHaveProperty('data.sent');
      expect(mailbox.of('email-verification')).toHaveLength(before);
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

  describe('redeeming the link', () => {
    it('rejects a token that was never issued', async () => {
      await post('/auth/verify-email')
        .send({ token: 'a'.repeat(43) })
        .expect(400);
    });

    it('rejects a malformed token before it reaches a lookup', async () => {
      await post('/auth/verify-email').send({ token: 'too-short' }).expect(400);
      await post('/auth/verify-email').send({}).expect(400);
    });

    it('expires a link after 24 hours', async () => {
      // Aged by hand rather than by waiting: the row is the only thing
      // that carries the deadline, and this is the one property of it
      // that a test can't observe any other way.
      const live = mailbox.token('email-verification', ownerEmail);
      const issued = await prisma.authToken.findFirstOrThrow({
        where: { userId: ownerId, type: 'EMAIL_VERIFICATION', usedAt: null },
        orderBy: { createdAt: 'desc' },
      });

      // Approximately, not exactly: `createdAt` is stamped by Postgres
      // and `expiresAt` is computed in Node from Date.now(), so the two
      // clocks are read a few milliseconds apart. A second of tolerance
      // distinguishes 24 hours from any other TTL anyone might set
      // without pinning the test to that skew.
      const ttlMs = issued.expiresAt.getTime() - issued.createdAt.getTime();
      expect(ttlMs).toBeGreaterThan(24 * 60 * 60 * 1000 - 1000);
      expect(ttlMs).toBeLessThanOrEqual(24 * 60 * 60 * 1000);

      await prisma.authToken.update({
        where: { id: issued.id },
        data: { expiresAt: new Date(Date.now() - 1000) },
      });

      const response = await post('/auth/verify-email')
        .send({ token: live })
        .expect(400);
      expect(errorMessage(response)).toContain('expired');

      // Still unverified, and still locked out.
      const stored = await prisma.user.findUniqueOrThrow({
        where: { id: ownerId },
      });
      expect(stored.emailVerifiedAt).toBeNull();
    });

    it('verifies the address, and says so on the returned user', async () => {
      // The previous test expired the outstanding link, so mint another.
      await resend(ownerEmail);
      const current = mailbox.token('email-verification', ownerEmail);

      const response = await post('/auth/verify-email')
        .send({ token: current })
        .expect(200);

      expect(
        data<{ emailVerifiedAt: string }>(response).emailVerifiedAt,
      ).toEqual(expect.any(String));

      const stored = await prisma.user.findUniqueOrThrow({
        where: { id: ownerId },
      });
      expect(stored.emailVerifiedAt).toBeInstanceOf(Date);
    });

    it('refuses the same link a second time', async () => {
      const alreadyUsed = mailbox.token('email-verification', ownerEmail);

      const response = await post('/auth/verify-email')
        .send({ token: alreadyUsed })
        .expect(400);

      // Distinguished from "not valid" on purpose: presenting the token
      // at all means already holding it, so nothing is disclosed, and
      // "you already did this" beats implying they were phished.
      expect(errorMessage(response)).toContain('already been used');
    });

    it('opens the gate — the same login that was refused now works', async () => {
      const response = await post('/auth/login')
        .send({ email: ownerEmail, password: ownerPassword })
        .expect(200);

      const { accessToken, user } = session(response);
      expect(accessToken).toEqual(expect.any(String));
      expect(user.emailVerifiedAt).toEqual(expect.any(String));

      // And the protected route that 403'd throughout now answers.
      await request(app.getHttpServer())
        .get(`/api/v1/restaurants/${restaurantId}/staff`)
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);
    });

    it('stops resending once the address is verified, without erroring', async () => {
      const before = mailbox.of('email-verification').length;

      // Must stay a silent 202: an error here would tell an anonymous
      // caller that this particular address exists *and* is verified,
      // which is strictly more than the unknown-address case discloses.
      const response = await resend(ownerEmail);

      expect(response.status).toBe(202);
      expect(mailbox.of('email-verification')).toHaveLength(before);
    });
  });
});
