import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types';
import { TestMailbox } from './utils/mailbox';
import { errorMessage, session } from './utils/response';
import { createTestPrismaClient } from './utils/prisma-client';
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
  let resetToken: string;
  /** Kept from the sign-up mail, to prove it can't be spent as a reset. */
  let verificationToken: string;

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
    // verification is mandatory. Grab the link before clearing, so the
    // reset assertions start from an empty mailbox but the cross-type
    // check below still has a real, *unspent* verification token.
    verificationToken = mailbox.token('email-verification', email);
    mailbox.reset();

    const owner = await prisma.user.findUniqueOrThrow({ where: { email } });
    userId = owner.id;
    restaurantId = owner.restaurantId as string;

    // Verified by writing the column rather than by redeeming the link,
    // for two reasons: redeeming it would consume the token this suite
    // needs to keep unspent, and this suite is about password reset —
    // the verification flow itself is exercised in its own spec.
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
    it('answers an unknown address exactly as it answers a known one, and mails nothing', async () => {
      const unknown = await forgotPassword(
        `nobody-${randomUUID().slice(0, 8)}@example.test`,
      );

      expect(unknown.status).toBe(202);
      expect(unknown.body).toMatchObject({ success: true });
      expect(mailbox.of('password-reset')).toHaveLength(0);
    });

    it('mails a link for a real account — with the same 202 as the unknown one', async () => {
      const known = await forgotPassword(email);

      expect(known.status).toBe(202);
      // Identical shape to the unknown-address response above: a
      // difference in either would turn this into an enumeration oracle.
      expect(known.body).toMatchObject({ success: true });

      const sent = mailbox.last('password-reset', email);
      expect(sent).toMatchObject({ to: email, expiresIn: 60 });
      // Nobody asked on this user's behalf, so the mail must not name an
      // Owner — that attribution is reserved for the staff-page route.
      expect(sent.requestedBy).toBeUndefined();

      resetToken = sent.token;
    });

    it('rejects a malformed address without spending a send', async () => {
      const before = mailbox.of('password-reset').length;

      await request(app.getHttpServer())
        .post('/api/v1/auth/forgot-password')
        .send({ email: 'not-an-email' })
        .expect(400);

      expect(mailbox.of('password-reset')).toHaveLength(before);
    });
  });

  describe('redeeming the link', () => {
    it('refuses a verification token presented as a password reset', async () => {
      // Both are 32 random bytes and indistinguishable by shape. A
      // verification link goes to an address nobody has proved yet, so
      // redeeming one here would be a straight privilege escalation.
      await request(app.getHttpServer())
        .post('/api/v1/auth/reset-password')
        .send({ token: verificationToken, password: newPassword })
        .expect(400);
    });

    it('rejects a new password that fails the length rule, leaving the token unspent', async () => {
      await request(app.getHttpServer())
        .post('/api/v1/auth/reset-password')
        .send({ token: resetToken, password: 'short' })
        .expect(400);

      // The DTO rejects before the service runs, so the link survives —
      // a mistyped password must not cost the user their only link.
      const stored = await prisma.user.findUniqueOrThrow({
        where: { id: userId },
      });
      expect(stored.passwordChangedAt).toBeNull();
    });

    it('sets the new password and signs the user straight in', async () => {
      const response = await request(app.getHttpServer())
        .post('/api/v1/auth/reset-password')
        .send({ token: resetToken, password: newPassword })
        .expect(200);

      const body = session(response);
      expect(body.user.id).toBe(userId);

      // The token handed back must actually work — its `iat` truncates
      // to the second and so lands marginally *before* the
      // millisecond-precise passwordChangedAt that produced it, which a
      // naive staleness check would reject.
      await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${body.accessToken}`)
        .expect(200);
    });

    it('also verifies the address, since only the mailbox owner could have clicked', async () => {
      const stored = await prisma.user.findUniqueOrThrow({
        where: { id: userId },
      });

      expect(stored.emailVerifiedAt).toBeInstanceOf(Date);
      expect(stored.passwordChangedAt).toBeInstanceOf(Date);
    });

    it('refuses the same link a second time', async () => {
      const response = await request(app.getHttpServer())
        .post('/api/v1/auth/reset-password')
        .send({ token: resetToken, password: 'Yet-Another-Password-3!' })
        .expect(400);

      expect(errorMessage(response)).toContain('already been used');
    });
  });

  describe('after the reset', () => {
    it('rejects tokens issued before the password changed', async () => {
      // The session that was open when the reset happened.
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
