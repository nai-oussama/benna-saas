import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { SubscriptionStatus } from '@prisma/client';
import { createTestPrismaClient } from './utils/prisma-client';
import { createTestApp } from './utils/test-app';
import { TestMailbox } from './utils/mailbox';
import { clearTrialClaims, uniqueTestPhone } from './utils/tenant-fixtures';

/**
 * Registration is open to anyone, so the first person to type an address
 * used to own it forever. An attacker could register a real restaurant's
 * address, never open the mailbox, and the genuine owner could never
 * sign up — and worse, their attempt mailed *them* the verification link
 * belonging to the attacker's account. Clicking it would confirm the
 * attacker's restaurant, under the attacker's password, on the victim's
 * own address.
 *
 * The rule now: only a verified account owns an address. An unverified
 * one is an unproven request that a later registration supersedes.
 */
describe('Registration cannot be squatted (e2e)', () => {
  let app: INestApplication<App>;
  let mailbox: TestMailbox;
  const prisma = createTestPrismaClient();
  const usedPhones: string[] = [];

  const PASSWORD = 'Sup3r-Secret-Test-Password!';

  beforeAll(async () => {
    mailbox = new TestMailbox();
    // Throttling off: registration is 5/hour per IP and this suite needs
    // more than that. The budget itself is asserted in
    // auth-registration.e2e-spec.
    app = await createTestApp({ mailbox, throttling: false });
  });

  afterAll(async () => {
    await prisma.user.deleteMany({
      where: { email: { contains: '@squat-test.example' } },
    });
    await prisma.restaurant.deleteMany({
      where: { name: { in: ['Attacker Kitchen', 'Genuine Kitchen'] } },
    });
    await clearTrialClaims(prisma, usedPhones);
    await app.close();
    await prisma.$disconnect();
  });

  function signup(email: string, restaurantName: string) {
    const restaurantPhone = uniqueTestPhone();
    usedPhones.push(restaurantPhone);
    return {
      restaurantName,
      restaurantPhone,
      name: 'Owner',
      email,
      password: PASSWORD,
    };
  }

  const register = (body: Record<string, unknown>) =>
    request(app.getHttpServer()).post('/api/v1/auth/register').send(body);

  it('lets the genuine owner take over an address an attacker registered but never verified', async () => {
    const email = `takeover-${Date.now()}@squat-test.example`;

    // 1. Attacker squats the address and never opens the mailbox.
    await register(signup(email, 'Attacker Kitchen')).expect(202);
    const attackerAccount = await prisma.user.findUniqueOrThrow({
      where: { email },
      select: { id: true, restaurantId: true, emailVerifiedAt: true },
    });
    expect(attackerAccount.emailVerifiedAt).toBeNull();

    mailbox.reset();

    // 2. The real owner registers the same address.
    await register(signup(email, 'Genuine Kitchen')).expect(202);

    const owner = await prisma.user.findUniqueOrThrow({
      where: { email },
      select: { id: true, restaurantId: true },
    });

    // The row is a different one: the squatter's account is gone, not
    // reused, so the attacker's password no longer opens this address.
    expect(owner.id).not.toBe(attackerAccount.id);
    expect(owner.restaurantId).not.toBe(attackerAccount.restaurantId);

    // 3. And the link that was mailed verifies the *owner's* account,
    // not the attacker's. This is the whole vulnerability: before, a
    // victim clicking their own signup link confirmed a stranger's
    // restaurant.
    const token = mailbox.token('email-verification', email);
    const verified = await request(app.getHttpServer())
      .post('/api/v1/auth/verify-email')
      .send({ token })
      .expect(200);

    expect((verified.body as { data: { id: string } }).data.id).toBe(owner.id);

    // The attacker's restaurant went with the account.
    expect(
      await prisma.restaurant.findUnique({
        where: { id: attackerAccount.restaurantId as string },
      }),
    ).toBeNull();
  });

  it('does not let a squatter burn the genuine owner’s free trial', async () => {
    const email = `trial-${Date.now()}@squat-test.example`;

    await register(signup(email, 'Attacker Kitchen')).expect(202);
    await register(signup(email, 'Genuine Kitchen')).expect(202);

    const owner = await prisma.user.findUniqueOrThrow({
      where: { email },
      select: { restaurantId: true },
    });
    const subscription = await prisma.subscription.findUniqueOrThrow({
      where: { restaurantId: owner.restaurantId as string },
      select: { status: true },
    });

    // TrialClaim.restaurantId is SetNull, so the squatter's claims would
    // have outlived their deleted restaurant and matched the real owner
    // on OWNER_EMAIL — handing them an already-expired subscription on
    // day one.
    expect(subscription.status).toBe(SubscriptionStatus.TRIAL);
  });

  it('leaves a verified account alone — that address really is taken', async () => {
    const email = `verified-${Date.now()}@squat-test.example`;

    await register(signup(email, 'Genuine Kitchen')).expect(202);
    const token = mailbox.token('email-verification', email);
    await request(app.getHttpServer())
      .post('/api/v1/auth/verify-email')
      .send({ token })
      .expect(200);

    const original = await prisma.user.findUniqueOrThrow({
      where: { email },
      select: { id: true },
    });

    mailbox.reset();
    await register(signup(email, 'Attacker Kitchen')).expect(202);

    // Untouched, and the attacker gets no verification link — only a
    // notice to the address's real holder.
    const after = await prisma.user.findUniqueOrThrow({
      where: { email },
      select: { id: true },
    });
    expect(after.id).toBe(original.id);
    expect(mailbox.of('email-verification')).toHaveLength(0);
    expect(mailbox.of('account-exists')).toHaveLength(1);
  });

  it('answers identically whether the address is new, squatted, or verified', async () => {
    const fresh = `enum-fresh-${Date.now()}@squat-test.example`;
    const squatted = `enum-squat-${Date.now()}@squat-test.example`;
    const verified = `enum-verified-${Date.now()}@squat-test.example`;

    await register(signup(squatted, 'Attacker Kitchen')).expect(202);

    await register(signup(verified, 'Genuine Kitchen')).expect(202);
    await request(app.getHttpServer())
      .post('/api/v1/auth/verify-email')
      .send({ token: mailbox.token('email-verification', verified) })
      .expect(200);

    const responses = await Promise.all([
      register(signup(fresh, 'Genuine Kitchen')),
      register(signup(squatted, 'Genuine Kitchen')),
      register(signup(verified, 'Genuine Kitchen')),
    ]);

    // Same status and same body shape in all three cases — the fix must
    // not have turned "was this address taken?" into something a
    // stranger can ask.
    for (const response of responses) {
      expect(response.status).toBe(202);
    }
    const bodies = responses.map((response) => {
      const body = response.body as { data: Record<string, unknown> };
      return { ...body.data, email: 'redacted' };
    });
    expect(bodies[1]).toEqual(bodies[0]);
    expect(bodies[2]).toEqual(bodies[0]);
  });
});
