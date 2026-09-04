import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { SubscriptionStatus } from '@prisma/client';
import request from 'supertest';
import { App } from 'supertest/types';
import { data } from './utils/response';
import { createTestPrismaClient } from './utils/prisma-client';
import { confirmTestAuthUser } from './utils/supabase-test-admin';
import { clearTrialClaims, uniqueTestPhone } from './utils/tenant-fixtures';
import { createTestApp } from './utils/test-app';

const TRIAL_DAYS = 15;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The free trial, end to end: one per business, fifteen days long, and
 * not renewable by opening a new account.
 *
 * The abuse this suite exists for is the ordinary one, not an exotic
 * one: the 15 days run out, so the owner registers again with a new
 * email address and a slightly different restaurant name, expecting
 * another fortnight. Every assertion below is about that path being
 * closed while a genuinely new business's path stays open.
 *
 * Requires a reachable Postgres with migrations applied.
 */
describe('Subscription trial (e2e)', () => {
  let app: INestApplication<App>;
  const prisma = createTestPrismaClient();

  const createdEmails: string[] = [];
  const claimedPhones: string[] = [];

  function uniqueEmail(label: string): string {
    const email = `trial-${label}-${randomUUID().slice(0, 8)}@example.test`;
    createdEmails.push(email);
    return email;
  }

  function claimPhone(): string {
    const phone = uniqueTestPhone();
    claimedPhones.push(phone);
    return phone;
  }

  async function register(body: Record<string, unknown>): Promise<void> {
    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send(body)
      .expect(202);
  }

  /** The subscription created for whichever restaurant this owner got. */
  async function subscriptionFor(email: string) {
    const user = await prisma.user.findUnique({
      where: { email: email.toLowerCase() },
      select: { restaurantId: true },
    });

    if (!user?.restaurantId) {
      throw new Error(`No restaurant was created for ${email}`);
    }

    const subscription = await prisma.subscription.findUnique({
      where: { restaurantId: user.restaurantId },
    });

    if (!subscription) {
      throw new Error(`No subscription was created for ${email}`);
    }

    return subscription;
  }

  beforeAll(async () => {
    // Throttling off: this suite makes more writes in a few seconds
    // than the per-route budgets allow in an hour, and those budgets are
    // asserted where they belong (see CreateTestAppOptions.throttling).
    app = await createTestApp({ throttling: false });
  });

  afterAll(async () => {
    const users = await prisma.user.findMany({
      where: { email: { in: createdEmails.map((e) => e.toLowerCase()) } },
      select: { restaurantId: true },
    });
    const restaurantIds = users
      .map((user) => user.restaurantId)
      .filter((id): id is string => id !== null);

    await prisma.trialClaim.deleteMany({
      where: { restaurantId: { in: restaurantIds } },
    });
    await prisma.restaurant.deleteMany({
      where: { id: { in: restaurantIds } },
    });
    await clearTrialClaims(prisma, claimedPhones);
    await prisma.$disconnect();
    await app.close();
  });

  it('starts a 15-day trial when the restaurant is created', async () => {
    const email = uniqueEmail('fresh');
    const before = Date.now();

    await register({
      restaurantName: 'Trial Fresh Kitchen',
      restaurantPhone: claimPhone(),
      name: 'Trial Owner',
      email,
      password: 'a-long-enough-password',
    });

    const subscription = await subscriptionFor(email);

    expect(subscription.status).toBe(SubscriptionStatus.TRIAL);
    expect(subscription.plan).toBe('PRO');
    expect(subscription.trialStartedAt).not.toBeNull();
    expect(subscription.trialEndsAt).not.toBeNull();

    // Exactly 15 × 24 hours after the start, to the millisecond — an
    // absolute instant, never "the 15th calendar day" (see
    // billing-period.util.ts).
    const started = subscription.trialStartedAt as Date;
    const ends = subscription.trialEndsAt as Date;
    expect(ends.getTime() - started.getTime()).toBe(TRIAL_DAYS * DAY_MS);
    expect(started.getTime()).toBeGreaterThanOrEqual(before - 5_000);

    // And nothing is paid for yet.
    expect(subscription.startedAt).toBeNull();
    expect(subscription.expiresAt).toBeNull();
  });

  it('gives a genuinely new business its own trial', async () => {
    const email = uniqueEmail('second-business');

    await register({
      restaurantName: 'A Completely Different Restaurant',
      restaurantPhone: claimPhone(),
      restaurantAddress: '90 Rue Somewhere Else',
      name: 'Another Owner',
      email,
      password: 'a-long-enough-password',
    });

    const subscription = await subscriptionFor(email);

    expect(subscription.status).toBe(SubscriptionStatus.TRIAL);
    expect(subscription.trialEndsAt).not.toBeNull();
  });

  it('refuses a second trial to the same business behind a new account and a new name', async () => {
    // The whole point of the feature. One phone number, two signups,
    // different owner email and different restaurant name each time.
    const phone = claimPhone();
    const first = uniqueEmail('abuse-first');
    const second = uniqueEmail('abuse-second');

    await register({
      restaurantName: 'Chez Abuse',
      restaurantPhone: phone,
      name: 'First Owner',
      email: first,
      password: 'a-long-enough-password',
    });

    await register({
      // Written differently on purpose: a normalization an abuser
      // defeats by adding a space or a country code is not a check.
      restaurantName: 'Chez Abuse 2 — Now With A New Name',
      restaurantPhone: `+213 ${phone.slice(1, 4)} ${phone.slice(4, 6)} ${phone.slice(6, 8)} ${phone.slice(8)}`,
      name: 'Second Owner',
      email: second,
      password: 'a-long-enough-password',
    });

    const firstSubscription = await subscriptionFor(first);
    const secondSubscription = await subscriptionFor(second);

    expect(firstSubscription.status).toBe(SubscriptionStatus.TRIAL);

    // The account exists and can sign in — registration must not fail —
    // but it starts expired and has to pay to serve customers.
    expect(secondSubscription.status).toBe(SubscriptionStatus.EXPIRED);
    expect(secondSubscription.trialStartedAt).toBeNull();
    expect(secondSubscription.trialEndsAt).toBeNull();
  });

  it('refuses a second trial when the owner reuses their email through a new restaurant', async () => {
    // The other half of the same abuse: a new phone number, but the
    // same mailbox — including the dot-and-plus variations that make it
    // look like a different address.
    const email = `trial-emailreuse-${randomUUID().slice(0, 8)}@example.test`;
    const tagged = email.replace('@', '+second@');
    createdEmails.push(email, tagged);

    await register({
      restaurantName: 'Email Reuse Kitchen',
      restaurantPhone: claimPhone(),
      name: 'Owner One',
      email,
      password: 'a-long-enough-password',
    });

    await register({
      restaurantName: 'Email Reuse Kitchen Two',
      restaurantPhone: claimPhone(),
      name: 'Owner Two',
      email: tagged,
      password: 'a-long-enough-password',
    });

    expect((await subscriptionFor(email)).status).toBe(
      SubscriptionStatus.TRIAL,
    );
    expect((await subscriptionFor(tagged)).status).toBe(
      SubscriptionStatus.EXPIRED,
    );
  });

  it('does not let deleting the restaurant buy a fresh trial', async () => {
    // TrialClaim.restaurantId is SetNull precisely so that "delete the
    // old restaurant first" is not the workaround.
    const phone = claimPhone();
    const first = uniqueEmail('deleted-first');
    const second = uniqueEmail('deleted-second');

    await register({
      restaurantName: 'Short Lived Kitchen',
      restaurantPhone: phone,
      name: 'Owner',
      email: first,
      password: 'a-long-enough-password',
    });

    const firstSubscription = await subscriptionFor(first);
    await prisma.restaurant.delete({
      where: { id: firstSubscription.restaurantId },
    });

    await register({
      restaurantName: 'Reborn Kitchen',
      restaurantPhone: phone,
      name: 'Owner Again',
      email: second,
      password: 'a-long-enough-password',
    });

    expect((await subscriptionFor(second)).status).toBe(
      SubscriptionStatus.EXPIRED,
    );
  });

  it('reports the trial to the owner with the days left, and expires it on the instant', async () => {
    const email = uniqueEmail('countdown');

    await register({
      restaurantName: 'Countdown Kitchen',
      restaurantPhone: claimPhone(),
      name: 'Countdown Owner',
      email,
      password: 'a-long-enough-password',
    });

    // Registration leaves the account unverified by design; confirm it
    // directly so this test can talk to the API as the Owner.
    //
    // Both stores, not just ours. Supabase refuses to open a session for
    // an unconfirmed address, so stamping only `emailVerifiedAt` leaves
    // a row that looks verified behind a sign-in that still fails.
    await confirmTestAuthUser(email);
    await prisma.user.update({
      where: { email: email.toLowerCase() },
      data: { emailVerifiedAt: new Date() },
    });

    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: 'a-long-enough-password' })
      .expect(200);
    const token = data<{ accessToken: string }>(login).accessToken;

    const live = await request(app.getHttpServer())
      .get('/api/v1/subscriptions/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const view = data<{
      status: string;
      entitled: boolean;
      daysRemaining: number;
      trialGranted: boolean;
      amountDue: number;
      currency: string;
    }>(live);

    expect(view.status).toBe('TRIAL');
    expect(view.entitled).toBe(true);
    expect(view.daysRemaining).toBe(TRIAL_DAYS);
    expect(view.trialGranted).toBe(true);
    expect(view.amountDue).toBe(5000);
    expect(view.currency).toBe('DZD');

    // Wind the clock forward by moving the deadline into the past — the
    // honest way to test expiry without waiting a fortnight.
    const subscription = await subscriptionFor(email);
    await prisma.subscription.update({
      where: { id: subscription.id },
      data: {
        trialStartedAt: new Date(Date.now() - 16 * DAY_MS),
        trialEndsAt: new Date(Date.now() - DAY_MS),
      },
    });

    const expired = await request(app.getHttpServer())
      .get('/api/v1/subscriptions/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(data<{ status: string; entitled: boolean }>(expired)).toMatchObject({
      status: 'EXPIRED',
      entitled: false,
    });

    // The lapse was written back, not merely reported — and recorded.
    const stored = await prisma.subscription.findUnique({
      where: { id: subscription.id },
    });
    expect(stored?.status).toBe(SubscriptionStatus.EXPIRED);

    const events = await prisma.subscriptionEvent.findMany({
      where: { subscriptionId: subscription.id },
      select: { type: true },
    });
    expect(events.map((event) => event.type)).toEqual(
      expect.arrayContaining(['TRIAL_STARTED', 'TRIAL_EXPIRED']),
    );
  });
});
