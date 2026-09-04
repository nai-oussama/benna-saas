import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types';
import { TestMailbox } from './utils/mailbox';
import { errorMessage, session } from './utils/response';
import { createTestPrismaClient } from './utils/prisma-client';
import { confirmTestAuthUser } from './utils/supabase-test-admin';
import { createTestApp } from './utils/test-app';
import { uniqueTestPhone } from './utils/tenant-fixtures';

/**
 * Forgotten passwords: POST /auth/forgot-password -> emailed link ->
 * POST /auth/reset-password.
 *
 * Two properties get most of the attention here, because both are
 * invisible in ordinary use and easy to regress:
 *
 *   1. The public endpoint must not reveal whether an address has an
 *      account — same status, same body, whether or not it does.
 *   2. Completing a reset must evict sessions opened with the old
 *      password. Without that the feature is theatre: whoever is already
 *      signed in — usually the exact person the reset is aimed at —
 *      simply carries on for the remaining 12 hours of their token.
 *
 * Requires a reachable Postgres with migrations applied.
 */
describe('Password reset (e2e)', () => {
  let app: INestApplication<App>;
  const prisma = createTestPrismaClient();
  const mailbox = new TestMailbox();

  // Budgets on this app instance's in-memory throttle store:
  //   /auth/forgot-password  3/hour  <- the tight one, counted below
  //   /auth/reset-password  10/min
  //   /auth/login            5/min
  //   /auth/register         5/hour
  // The suite spends 2 forgot-password calls and 3 logins, deliberately
  // leaving headroom; the reset flow's own tokens come back from
  // /auth/reset-password directly rather than from extra logins.
  //
  // One of those logins is in beforeAll: registration no longer returns
  // a session (verification is mandatory), so a token that predates the
  // password change has to be obtained the way a real user would.
  const email = `reset-owner-${randomUUID().slice(0, 8)}@example.test`;
  const originalPassword = 'Sup3r-Secret-Test-Password!';
  const newPassword = 'An-Even-Better-Password-2!';

  let userId: string;
  let restaurantId: string;
  /** Issued by signing in before the password changes. */
  let staleToken: string;

  async function forgotPassword(address: string): Promise<request.Response> {
    return request(app.getHttpServer())
      .post('/api/v1/auth/forgot-password')
      .send({ email: address });
  }

  /**
   * Blocks until the wall clock crosses into a new second.
   *
   * A JWT's `iat` has one-second resolution, and JwtStrategy
   * deliberately lets a token issued in the *same* second as a password
   * change through — otherwise it would reject the very token the reset
   * itself hands back, whose `iat` truncates to fractionally before the
   * millisecond-precise `passwordChangedAt` that produced it.
   *
   * This suite otherwise runs comfortably inside a single second, so the
   * session registered in `beforeAll` would be same-second with the
   * reset and would survive it *correctly* — measuring the grace window
   * instead of the eviction it is meant to measure. One short wait makes
   * the stale session genuinely older, which is the realistic case: no
   * real user resets a password in the same second they signed in.
   */
  async function waitForNextSecond(): Promise<void> {
    const remaining = 1000 - (Date.now() % 1000);
    await new Promise((resolve) => setTimeout(resolve, remaining + 50));
  }

  beforeAll(async () => {
    app = await createTestApp({ mailbox });

    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        restaurantName: 'Reset Test Kitchen',
        restaurantPhone: uniqueTestPhone(),
        name: 'Reset Owner',
        email,
        password: originalPassword,
      })
      .expect(202);

    // Registration mails a verification link but hands back no session —
    // verification is mandatory, and the link itself is Supabase's to
    // send, so there is nothing here to intercept.
    mailbox.reset();

    const owner = await prisma.user.findUniqueOrThrow({ where: { email } });
    userId = owner.id;
    restaurantId = owner.restaurantId as string;

    // Confirmed directly rather than by redeeming a link: this suite is
    // about password reset, and the verification flow is exercised in
    // its own spec. Both stores have to move — Supabase refuses to open
    // a session for an unconfirmed address, so stamping only our column
    // would leave a row that looks verified behind a sign-in that fails.
    await confirmTestAuthUser(email);
    await prisma.user.update({
      where: { id: userId },
      data: { emailVerifiedAt: new Date() },
    });

    // Only now can the account sign in at all, which is what makes this
    // token a realistic "session that predates the reset".
    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: originalPassword })
      .expect(200);
    staleToken = session(login).accessToken;

    // Ages `staleToken` past the second boundary — see the helper.
    await waitForNextSecond();
  });

  afterAll(async () => {
    await prisma.restaurant.delete({ where: { id: restaurantId } });
    await prisma.$disconnect();
    await app.close();
  });

  describe('requesting a link', () => {
    /**
     * Whether a link was actually mailed is no longer observable from
     * this process — Supabase mints and sends it. That removes the old
     * "and mails nothing" half of this assertion, but not the property
     * it was protecting: the response itself must not vary, and that is
     * what an enumeration oracle would read.
     */
    it('answers an unknown address exactly as it answers a known one', async () => {
      const unknown = await forgotPassword(
        `nobody-${randomUUID().slice(0, 8)}@example.test`,
      );
      const known = await forgotPassword(email);

      expect(unknown.status).toBe(202);
      expect(known.status).toBe(202);
      // Compared without the envelope's own `timestamp`, which differs
      // between any two responses and is not a signal about the address.
      expect(known.body).toMatchObject({ success: true });
      expect(unknown.body).toMatchObject({ success: true });
      expect(Object.keys(known.body as object).sort()).toEqual(
        Object.keys(unknown.body as object).sort(),
      );
    });

    it('rejects a malformed address', async () => {
      await request(app.getHttpServer())
        .post('/api/v1/auth/forgot-password')
        .send({ email: 'not-an-email' })
        .expect(400);
    });
  });

  /**
   * Redeeming the link is Supabase's transaction now, and the assertions
   * that used to sit here — single use, cross-type confusion between a
   * verification and a reset token, TTL — were about `auth_tokens`, a
   * table this migration dropped.
   *
   * What replaced it is genuinely different in shape and still entirely
   * ours: the recovery link establishes a real (if narrow) Supabase
   * session in the browser *before* this endpoint is reached, so the
   * proof of mailbox control arrives in the Authorization header and the
   * request body carries nothing but the new password. A session is
   * therefore all that is needed to exercise the whole thing.
   */
  describe('completing a reset from the recovery session', () => {
    it('rejects a password that fails the length rule, changing nothing', async () => {
      await request(app.getHttpServer())
        .post('/api/v1/auth/reset-password')
        .set('Authorization', `Bearer ${staleToken}`)
        .send({ password: 'short' })
        .expect(400);

      // The DTO rejects before the service runs, so nothing moved — a
      // mistyped password must not cost the user their session.
      const stored = await prisma.user.findUniqueOrThrow({
        where: { id: userId },
      });
      expect(stored.passwordChangedAt).toBeNull();
    });

    it('sets the new password and hands back a session that works', async () => {
      const response = await request(app.getHttpServer())
        .post('/api/v1/auth/reset-password')
        .set('Authorization', `Bearer ${staleToken}`)
        .send({ password: newPassword })
        .expect(200);

      const body = session(response);
      expect(body.user.id).toBe(userId);

      // The token handed back must actually work. Its `iat` truncates to
      // the second and so lands marginally *before* the
      // millisecond-precise passwordChangedAt that produced it, which a
      // naive staleness check would reject — see isIssuedBeforeCutoff.
      await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${body.accessToken}`)
        .expect(200);
    });

    it('also confirms the address, since only the mailbox owner could have clicked', async () => {
      const stored = await prisma.user.findUniqueOrThrow({
        where: { id: userId },
      });

      expect(stored.emailVerifiedAt).toBeInstanceOf(Date);
      expect(stored.passwordChangedAt).toBeInstanceOf(Date);
    });
  });

  describe('after the reset', () => {
    /**
     * The property the whole feature rests on. Supabase can revoke a
     * refresh token but cannot revoke an access token it has already
     * issued, so without our own cutoff the person the reset is aimed at
     * simply carries on with the session they already had.
     */
    it('rejects tokens issued before the password changed', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${staleToken}`)
        .expect(401);

      expect(errorMessage(response)).toContain('password was changed');
    });

    it('refuses the old password and accepts the new one', async () => {
      await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email, password: originalPassword })
        .expect(401);

      const response = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email, password: newPassword })
        .expect(200);

      await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${session(response).accessToken}`)
        .expect(200);
    });
  });
});
