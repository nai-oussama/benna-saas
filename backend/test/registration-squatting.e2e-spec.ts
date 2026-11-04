import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { SubscriptionStatus } from '@prisma/client';
import { createTestPrismaClient } from './utils/prisma-client';
import { confirmTestAuthUser } from './utils/supabase-test-admin';
import { createTestApp } from './utils/test-app';
import { stubResetMail } from './utils/reset-mail-spy';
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
  let resetMail: jest.SpyInstance;
  const prisma = createTestPrismaClient();
  const usedPhones: string[] = [];

  const PASSWORD = 'Sup3r-Secret-Test-Password!';

  beforeAll(async () => {
    // Throttling off: registration is 5/hour per IP and this suite needs
    // more than that. The budget itself is asserted in
    // auth-registration.e2e-spec.
    app = await createTestApp({ throttling: false });
    resetMail = stubResetMail(app);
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

  /**
   * Marks an address confirmed in both stores, standing in for the owner
   * clicking their link.
   *
   * `reclaimEmail` decides whether an address is genuinely spoken for by
   * reading `users.emailVerifiedAt`, so that column is what these tests
   * actually turn; the Supabase side is moved in step with it so the
   * identity cannot be reclaimed out from under a confirmed row.
   */
  async function confirmAccount(address: string): Promise<void> {
    await confirmTestAuthUser(address);
    await prisma.user.update({
      where: { email: address },
      data: { emailVerifiedAt: new Date() },
    });
  }

  it('lets the genuine owner take over an address an attacker registered but never verified', async () => {
    const email = `takeover-${Date.now()}@squat-test.example`;

    // 1. Attacker squats the address and never opens the mailbox.
    await register(signup(email, 'Attacker Kitchen')).expect(202);
    const attackerAccount = await prisma.user.findUniqueOrThrow({
      where: { email },
      select: { id: true, restaurantId: true, emailVerifiedAt: true },
    });
    expect(attackerAccount.emailVerifiedAt).toBeNull();

    resetMail.mockClear();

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

    // 3. The attacker's restaurant went with the account.
    //
    // The old third step confirmed the mailed link and asserted it
    // verified the *owner's* row rather than the attacker's — the whole
    // vulnerability. Supabase owns that link now, so what is asserted
    // instead is the condition that made the vulnerability possible:
    // the squatter's row and restaurant are genuinely gone, so there is
    // no longer a stranger's account for a confirmation to land on.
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
    await confirmAccount(email);

    const original = await prisma.user.findUniqueOrThrow({
      where: { email },
      select: { id: true },
    });

    resetMail.mockClear();
    await register(signup(email, 'Attacker Kitchen')).expect(202);

    // Untouched, and the attacker gets no verification link — only a
    // password-reset mail to the address's real holder.
    const after = await prisma.user.findUniqueOrThrow({
      where: { email },
      select: { id: true },
    });
    expect(after.id).toBe(original.id);
    // The attacker gets nothing; the address's real holder gets a reset
    // link they alone can open. (That a fresh confirmation link is not
    // mailed instead is not observable here — the branch is pinned by
    // which Supabase send was made.)
    expect(resetMail).toHaveBeenCalledTimes(1);
    expect(resetMail).toHaveBeenCalledWith(email, expect.any(String));
  });

  it('answers identically whether the address is new, squatted, or verified', async () => {
    const fresh = `enum-fresh-${Date.now()}@squat-test.example`;
    const squatted = `enum-squat-${Date.now()}@squat-test.example`;
    const verified = `enum-verified-${Date.now()}@squat-test.example`;

    await register(signup(squatted, 'Attacker Kitchen')).expect(202);

    await register(signup(verified, 'Genuine Kitchen')).expect(202);
    await confirmAccount(verified);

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
