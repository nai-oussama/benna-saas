import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types';
import { stubResetMail } from './utils/reset-mail-spy';
import { data } from './utils/response';
import { createTestPrismaClient } from './utils/prisma-client';
import { createTestApp } from './utils/test-app';
import { clearTrialClaims, uniqueTestPhone } from './utils/tenant-fixtures';

/**
 * Self-service registration, examined as the attack surface it is: the
 * only write in the API a complete stranger can reach.
 *
 * Two properties are under test, and neither is about the happy path.
 *
 * 1. **It does not answer "does this address have an account?"** Every
 *    response is identical — status, body, and the fact that mail was
 *    sent — whether the address is brand new or already registered. The
 *    assertions compare the two cases directly rather than checking each
 *    against a literal, because the property is *sameness*: a change
 *    that alters both paths in step is fine, one that alters either
 *    alone is the bug.
 *
 * 2. **It is rate limited.** Registration creates rows, sends mail to an
 *    address the caller chose, and burns a bcrypt round per call. The
 *    uniform response above only buys so much if an attacker can make
 *    ten thousand of them.
 *
 * Requires a reachable Postgres with migrations applied.
 */
describe('Registration (e2e)', () => {
  const prisma = createTestPrismaClient();
  const password = 'Sup3r-Secret-Test-Password!';

  /** Emails registered by a test, torn down at the end. */
  const createdEmails: string[] = [];

  function uniqueEmail(label: string): string {
    const email = `register-${label}-${randomUUID().slice(0, 8)}@example.test`;
    createdEmails.push(email);
    return email;
  }

  /** Phones this suite's registrations claimed, cleared at the end —
   * a trial claim outlives its restaurant by design. */
  const claimedPhones: string[] = [];

  function signup(email: string) {
    // A fresh number per signup: registration now requires one, and it
    // is what the free trial is claimed against, so reusing a literal
    // would make the second signup in the file a different case from
    // the first.
    const restaurantPhone = uniqueTestPhone();
    claimedPhones.push(restaurantPhone);

    return {
      restaurantName: 'Registration Test Kitchen',
      restaurantPhone,
      name: 'Registration Owner',
      email,
      password,
    };
  }

  afterAll(async () => {
    const users = await prisma.user.findMany({
      where: { email: { in: createdEmails } },
      select: { restaurantId: true },
    });
    const restaurantIds = users
      .map((user) => user.restaurantId)
      .filter((id): id is string => id !== null);

    await prisma.restaurant.deleteMany({
      where: { id: { in: restaurantIds } },
    });
    await clearTrialClaims(prisma, claimedPhones);
    await prisma.$disconnect();
  });

  describe('email enumeration', () => {
    let app: INestApplication<App>;
    let resetMail: jest.SpyInstance;

    // A fresh app — and therefore a fresh throttle store and a fresh
    // reset-mail stub — per test. Registration is budgeted at 5/hour per IP and
    // these tests spend two apiece; sharing one instance would have the
    // later tests measuring the rate limiter instead of the property
    // they name. The limit itself is asserted in "rate limiting" below.
    beforeEach(async () => {
      app = await createTestApp();
      resetMail = stubResetMail(app);
    });

    afterEach(async () => {
      await app.close();
    });

    it('answers a duplicate address exactly as it answers a new one', async () => {
      const taken = uniqueEmail('taken');

      const first = await request(app.getHttpServer())
        .post('/api/v1/auth/register')
        .send(signup(taken));

      const second = await request(app.getHttpServer())
        .post('/api/v1/auth/register')
        .send(signup(taken));

      expect(second.status).toBe(first.status);
      expect(second.status).toBe(202);

      // Bodies identical but for the timestamp the envelope stamps on
      // every response.
      const firstBody = data<Record<string, unknown>>(first);
      const secondBody = data<Record<string, unknown>>(second);
      expect(secondBody).toEqual(firstBody);
      expect(secondBody).toEqual({ email: taken, verificationRequired: true });
    });

    it('never says "already registered" anywhere in the response', async () => {
      const taken = uniqueEmail('taken-message');
      await request(app.getHttpServer())
        .post('/api/v1/auth/register')
        .send(signup(taken));

      const duplicate = await request(app.getHttpServer())
        .post('/api/v1/auth/register')
        .send(signup(taken));

      const serialized = JSON.stringify(duplicate.body).toLowerCase();
      expect(serialized).not.toContain('already');
      expect(serialized).not.toContain('conflict');
      expect(serialized).not.toContain('exists');
      expect(duplicate.status).not.toBe(409);
    });

    it('creates no second account or restaurant for the duplicate attempt', async () => {
      const taken = uniqueEmail('no-double-write');

      await request(app.getHttpServer())
        .post('/api/v1/auth/register')
        .send(signup(taken));
      const restaurantsAfterFirst = await prisma.restaurant.count();

      await request(app.getHttpServer())
        .post('/api/v1/auth/register')
        .send(signup(taken));

      // The uniform response must not be achieved by actually letting
      // the second signup through.
      expect(await prisma.user.count({ where: { email: taken } })).toBe(1);
      expect(await prisma.restaurant.count()).toBe(restaurantsAfterFirst);
    });

    // Every path mails something, all of it through Supabase: a
    // confirmation link for a new or unconfirmed address, a password
    // reset for a confirmed one. Only the reset is stubbed and counted
    // here. Response uniformity, which is what an enumerating stranger
    // actually reads, is asserted directly above; the two branch
    // behaviours are pinned by the two tests below.

    it('resends the link when the existing account never confirmed', async () => {
      const pending = uniqueEmail('still-pending');

      await request(app.getHttpServer())
        .post('/api/v1/auth/register')
        .send(signup(pending));
      await request(app.getHttpServer())
        .post('/api/v1/auth/register')
        .send(signup(pending));

      // Almost always the same person trying again because the first
      // mail was lost, so give them the link rather than a dead end.
      //
      // The link itself is Supabase's to send and cannot be counted from
      // here. What this asserts is the branch: an unconfirmed duplicate
      // must NOT get a password reset, because for them re-sending the
      // confirmation really is the helpful answer.
      expect(resetMail).not.toHaveBeenCalled();
    });

    it('mails a confirmed account a password reset, as forgot-password would', async () => {
      const confirmed = uniqueEmail('already-confirmed');

      await request(app.getHttpServer())
        .post('/api/v1/auth/register')
        .send(signup(confirmed));
      await prisma.user.update({
        where: { email: confirmed },
        data: { emailVerifiedAt: new Date() },
      });
      resetMail.mockClear();

      await request(app.getHttpServer())
        .post('/api/v1/auth/register')
        .send(signup(confirmed));

      // The link lands in the address holder's own inbox, so the
      // stranger who typed it gains nothing — the same message the public
      // forgot-password route sends that address on request.
      expect(resetMail).toHaveBeenCalledTimes(1);
      expect(resetMail).toHaveBeenCalledWith(
        confirmed,
        expect.stringMatching(/\/staff\/reset-password$/),
      );
    });
  });

  describe('rate limiting', () => {
    let app: INestApplication<App>;

    // A fresh app, and therefore a fresh throttler store — the limit is
    // counted per app instance, so this suite gets the whole budget to
    // spend rather than whatever the enumeration tests left over.
    beforeAll(async () => {
      app = await createTestApp();
    });

    afterAll(async () => {
      await app.close();
    });

    it('starts refusing once the hourly budget is spent', async () => {
      const statuses: number[] = [];

      // The budget is 5/hour per IP (see AuthController). Six attempts:
      // the sixth must be refused.
      for (let attempt = 0; attempt < 6; attempt += 1) {
        const response = await request(app.getHttpServer())
          .post('/api/v1/auth/register')
          .send(signup(uniqueEmail(`throttle-${attempt}`)));
        statuses.push(response.status);
      }

      expect(statuses.slice(0, 5)).toEqual([202, 202, 202, 202, 202]);
      expect(statuses[5]).toBe(429);
    });

    it('refuses further attempts without creating anything', async () => {
      const email = uniqueEmail('throttled-no-write');

      await request(app.getHttpServer())
        .post('/api/v1/auth/register')
        .send(signup(email))
        .expect(429);

      // ThrottlerGuard runs ahead of everything else (see AppModule), so
      // a refused request costs no bcrypt round, no rows and no mail.
      expect(await prisma.user.findUnique({ where: { email } })).toBeNull();
    });

    it('applies to an address that already exists, too', async () => {
      // Otherwise the duplicate path would be an unlimited oracle: the
      // throttle has to be spent before the branch is chosen, not after.
      await request(app.getHttpServer())
        .post('/api/v1/auth/register')
        .send(signup(createdEmails[0]))
        .expect(429);
    });
  });
});
