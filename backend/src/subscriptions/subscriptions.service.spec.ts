import {
  BusinessSignalType,
  Subscription,
  SubscriptionStatus,
} from '@prisma/client';
import { SubscriptionRequiredException } from '../common/exceptions/subscription-required.exception';
import { PrismaService } from '../database';
import { BillingPlanService } from './billing-plan';
import { SubscriptionsService } from './subscriptions.service';

const RESTAURANT_ID = 'restaurant-1';
const NOW = new Date('2026-08-17T12:00:00.000Z');

function buildPrismaMock() {
  return {
    subscription: {
      create: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    subscriptionEvent: { create: jest.fn() },
    trialClaim: {
      findMany: jest.fn().mockResolvedValue([]),
      // Typed rather than a bare jest.fn() so the assertion below can
      // read the claims that were written without casting through `any`.
      createMany: jest.fn<
        Promise<unknown>,
        [{ data: { type: BusinessSignalType; value: string }[] }]
      >(),
    },
  };
}

/** 15 days at 5,000 DZD — the plan as sold, without a ConfigService. */
function buildPlan(): BillingPlanService {
  return {
    trialDays: 15,
    monthlyPrice: 5000,
    currency: 'DZD',
    periodMonths: 1,
    amountDue: 5000,
  } as unknown as BillingPlanService;
}

function buildSubscription(
  overrides: Partial<Subscription> = {},
): Subscription {
  return {
    id: 'subscription-1',
    restaurantId: RESTAURANT_ID,
    plan: 'PRO',
    status: SubscriptionStatus.TRIAL,
    trialStartedAt: NOW,
    trialEndsAt: new Date('2026-09-01T12:00:00.000Z'),
    startedAt: null,
    expiresAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function buildService(prisma: ReturnType<typeof buildPrismaMock>) {
  return new SubscriptionsService(
    prisma as unknown as PrismaService,
    buildPlan(),
  );
}

describe('SubscriptionsService.provision', () => {
  it('starts a 15-day trial and claims it against every business signal', async () => {
    const prisma = buildPrismaMock();
    prisma.subscription.create.mockResolvedValue(buildSubscription());
    const service = buildService(prisma);

    await service.provision(
      prisma as unknown as PrismaService,
      {
        restaurantId: RESTAURANT_ID,
        restaurantName: 'Chez Amine',
        phone: '0555 01 02 03',
        address: '12 Rue Didouche',
        ownerEmail: 'amine@example.test',
      },
      NOW,
    );

    expect(prisma.subscription.create).toHaveBeenCalledWith({
      data: {
        restaurantId: RESTAURANT_ID,
        status: SubscriptionStatus.TRIAL,
        trialStartedAt: NOW,
        // Exactly 15 × 24h after the start, per the plan.
        trialEndsAt: new Date('2026-09-01T12:00:00.000Z'),
      },
    });

    // All three signals are claimed, not just the account's email —
    // claiming only the email would make the trial renewable by
    // registering a new address.
    const [claimed] = prisma.trialClaim.createMany.mock.calls[0];
    expect(claimed.data.map((claim) => claim.type)).toEqual([
      BusinessSignalType.PHONE,
      BusinessSignalType.NAME_ADDRESS,
      BusinessSignalType.OWNER_EMAIL,
    ]);
  });

  it('refuses a second trial to a business that already used one, without failing the signup', async () => {
    const prisma = buildPrismaMock();
    // The same phone number, claimed by an earlier restaurant.
    prisma.trialClaim.findMany.mockResolvedValue([
      { type: BusinessSignalType.PHONE, value: '555010203' },
    ]);
    prisma.subscription.create.mockResolvedValue(
      buildSubscription({
        status: SubscriptionStatus.EXPIRED,
        trialStartedAt: null,
        trialEndsAt: null,
      }),
    );
    const service = buildService(prisma);

    const subscription = await service.provision(
      prisma as unknown as PrismaService,
      {
        restaurantId: 'restaurant-2',
        // New name, new owner email — the exact shape of the abuse.
        restaurantName: 'Chez Amine 2',
        phone: '+213 555 01 02 03',
        ownerEmail: 'amine.new@example.test',
      },
      NOW,
    );

    // Created, and created expired: the account works, the product does
    // not until they pay. Registration itself must not fail.
    expect(subscription.status).toBe(SubscriptionStatus.EXPIRED);
    expect(prisma.subscription.create).toHaveBeenCalledWith({
      data: {
        restaurantId: 'restaurant-2',
        status: SubscriptionStatus.EXPIRED,
      },
    });
    expect(prisma.trialClaim.createMany).not.toHaveBeenCalled();
  });

  it('takes the trial back if it lost a race for the same signals', async () => {
    const prisma = buildPrismaMock();
    prisma.subscription.create.mockResolvedValue(buildSubscription());
    prisma.subscription.update.mockResolvedValue(
      buildSubscription({ status: SubscriptionStatus.EXPIRED }),
    );
    // Free on the first look, taken by another restaurant on the
    // re-read after our own insert — a concurrent signup won.
    prisma.trialClaim.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        { type: BusinessSignalType.PHONE, value: '555010203' },
      ]);
    const service = buildService(prisma);

    const subscription = await service.provision(
      prisma as unknown as PrismaService,
      {
        restaurantId: RESTAURANT_ID,
        restaurantName: 'Chez Amine',
        phone: '0555010203',
      },
      NOW,
    );

    expect(subscription.status).toBe(SubscriptionStatus.EXPIRED);
    expect(prisma.subscription.update).toHaveBeenCalledWith({
      where: { id: 'subscription-1' },
      data: {
        status: SubscriptionStatus.EXPIRED,
        trialStartedAt: null,
        trialEndsAt: null,
      },
    });
  });
});

describe('SubscriptionsService.resolve', () => {
  it('reports a live trial with the days left, rounded up', async () => {
    const prisma = buildPrismaMock();
    prisma.subscription.findUnique.mockResolvedValue(
      buildSubscription({ trialEndsAt: new Date('2026-08-20T06:00:00Z') }),
    );
    const service = buildService(prisma);

    const resolved = await service.resolve(RESTAURANT_ID, NOW);

    expect(resolved.status).toBe(SubscriptionStatus.TRIAL);
    expect(resolved.entitled).toBe(true);
    expect(resolved.daysRemaining).toBe(3);
  });

  it('reports an elapsed trial as expired and writes the lapse back', async () => {
    const prisma = buildPrismaMock();
    prisma.subscription.findUnique.mockResolvedValue(
      // Ended yesterday; the stored row still says TRIAL because nothing
      // sweeps the table.
      buildSubscription({ trialEndsAt: new Date('2026-08-16T12:00:00Z') }),
    );
    const service = buildService(prisma);

    const resolved = await service.resolve(RESTAURANT_ID, NOW);

    expect(resolved.status).toBe(SubscriptionStatus.EXPIRED);
    expect(resolved.entitled).toBe(false);
    expect(prisma.subscription.updateMany).toHaveBeenCalledWith({
      // Guarded on the status we read, so concurrent readers produce one
      // transition between them.
      where: { id: 'subscription-1', status: SubscriptionStatus.TRIAL },
      data: { status: SubscriptionStatus.EXPIRED },
    });
    expect(prisma.subscriptionEvent.create).toHaveBeenCalled();
  });

  it('records no second audit row when another request already wrote the lapse', async () => {
    const prisma = buildPrismaMock();
    prisma.subscription.findUnique.mockResolvedValue(
      buildSubscription({ trialEndsAt: new Date('2026-08-16T12:00:00Z') }),
    );
    prisma.subscription.updateMany.mockResolvedValue({ count: 0 });
    const service = buildService(prisma);

    await service.resolve(RESTAURANT_ID, NOW);

    expect(prisma.subscriptionEvent.create).not.toHaveBeenCalled();
  });

  it('keeps an active paid subscription entitled until its expiry instant', async () => {
    const prisma = buildPrismaMock();
    prisma.subscription.findUnique.mockResolvedValue(
      buildSubscription({
        status: SubscriptionStatus.ACTIVE,
        startedAt: new Date('2026-07-17T12:00:00Z'),
        expiresAt: new Date('2026-09-17T12:00:00Z'),
      }),
    );
    const service = buildService(prisma);

    const resolved = await service.resolve(RESTAURANT_ID, NOW);

    expect(resolved.status).toBe(SubscriptionStatus.ACTIVE);
    expect(resolved.entitled).toBe(true);
    expect(resolved.daysRemaining).toBe(31);
  });

  it('never lets a suspended subscription become entitled by waiting', async () => {
    const prisma = buildPrismaMock();
    prisma.subscription.findUnique.mockResolvedValue(
      buildSubscription({
        status: SubscriptionStatus.SUSPENDED,
        expiresAt: new Date('2027-01-01T00:00:00Z'),
      }),
    );
    const service = buildService(prisma);

    const resolved = await service.resolve(RESTAURANT_ID, NOW);

    expect(resolved.status).toBe(SubscriptionStatus.SUSPENDED);
    expect(resolved.entitled).toBe(false);
  });
});

describe('SubscriptionsService.assertEntitled', () => {
  it('passes a restaurant inside its trial', async () => {
    const prisma = buildPrismaMock();
    prisma.subscription.findUnique.mockResolvedValue(buildSubscription());
    const service = buildService(prisma);

    await expect(
      service.assertEntitled(RESTAURANT_ID, NOW),
    ).resolves.toBeUndefined();
  });

  it('refuses an expired one with a 402', async () => {
    const prisma = buildPrismaMock();
    prisma.subscription.findUnique.mockResolvedValue(
      buildSubscription({ status: SubscriptionStatus.EXPIRED }),
    );
    const service = buildService(prisma);

    await expect(service.assertEntitled(RESTAURANT_ID, NOW)).rejects.toThrow(
      SubscriptionRequiredException,
    );
  });

  it("tells a diner something a diner can act on, not the owner's billing state", async () => {
    const prisma = buildPrismaMock();
    prisma.subscription.findUnique.mockResolvedValue(
      buildSubscription({ status: SubscriptionStatus.EXPIRED }),
    );
    const service = buildService(prisma);

    // The customer surface (QR scan, order creation) refuses with a
    // message written for the person holding the phone: the plan, the
    // price and "subscribe" are the Owner's business, not the diner's.
    await expect(service.assertServable(RESTAURANT_ID, NOW)).rejects.toThrow(
      /not taking orders right now/i,
    );
    await expect(
      service.assertServable(RESTAURANT_ID, NOW),
    ).rejects.not.toThrow(/subscri/i);
  });

  it('fails closed when a restaurant has no subscription row at all', async () => {
    const prisma = buildPrismaMock();
    prisma.subscription.findUnique.mockResolvedValue(null);
    const service = buildService(prisma);

    // Should be unreachable — every creation path provisions one — which
    // is exactly why it must not be treated as "fine, let them through".
    await expect(service.assertEntitled(RESTAURANT_ID, NOW)).rejects.toThrow(
      SubscriptionRequiredException,
    );
  });
});
