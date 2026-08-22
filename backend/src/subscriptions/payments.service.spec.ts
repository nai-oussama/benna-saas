import { ConflictException, NotFoundException } from '@nestjs/common';
import {
  Payment,
  PaymentStatus,
  Prisma,
  StaffRole,
  Subscription,
  SubscriptionEventType,
  SubscriptionStatus,
} from '@prisma/client';
import { PrismaService } from '../database';
import { BillingPlanService } from './billing-plan';
import { PaymentProofsService } from './payment-proofs.service';
import { PaymentsService } from './payments.service';
import { EventActor, SubscriptionsService } from './subscriptions.service';

const RESTAURANT_ID = 'restaurant-1';
const SUBSCRIPTION_ID = 'subscription-1';
const NOW = new Date('2026-08-17T12:00:00.000Z');

const OWNER: EventActor = {
  id: 'owner-1',
  email: 'owner@example.test',
  role: StaffRole.OWNER,
};

const ADMIN: EventActor = {
  id: 'admin-1',
  email: 'admin@example.test',
  role: StaffRole.SYSTEM_ADMIN,
};

function buildSubscription(
  overrides: Partial<Subscription> = {},
): Subscription {
  return {
    id: SUBSCRIPTION_ID,
    restaurantId: RESTAURANT_ID,
    plan: 'PRO',
    status: SubscriptionStatus.EXPIRED,
    trialStartedAt: null,
    trialEndsAt: null,
    startedAt: null,
    expiresAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function buildPayment(overrides: Partial<Payment> = {}): Payment {
  return {
    id: 'payment-1',
    restaurantId: RESTAURANT_ID,
    subscriptionId: SUBSCRIPTION_ID,
    amount: new Prisma.Decimal('5000'),
    currency: 'DZD',
    method: 'EDAHABIA',
    status: PaymentStatus.PENDING,
    periodMonths: 1,
    proofFileName: 'proof.png',
    proofMimeType: 'image/png',
    proofBytes: 1024,
    transactionReference: null,
    submittedById: OWNER.id,
    submittedAt: NOW,
    reviewedById: null,
    reviewedAt: null,
    rejectionReason: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function buildHarness(options: { subscription?: Subscription } = {}) {
  const tx = {
    payment: {
      // Typed so the assertions can read back what was written —
      // notably the amount and the status — without casting the call
      // arguments through `any`.
      create: jest.fn<Promise<Payment>, [{ data: Payment }]>(({ data }) =>
        Promise.resolve(buildPayment(data)),
      ),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
  };

  const prisma = {
    payment: {
      findFirst: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
      findUnique: jest.fn().mockResolvedValue(buildPayment()),
    },
    $transaction: jest.fn((callback: (client: typeof tx) => unknown) =>
      callback(tx),
    ),
  };

  const subscription = options.subscription ?? buildSubscription();
  const subscriptions = {
    resolve: jest.fn().mockResolvedValue({
      subscription,
      status: subscription.status,
      entitled: false,
      daysRemaining: 0,
    }),
    record: jest.fn().mockResolvedValue(undefined),
    extendPaidPeriod: jest
      .fn<Promise<Subscription>, [unknown, Subscription, Date]>()
      .mockResolvedValue(subscription),
  };

  const proofs = {
    store: jest.fn().mockResolvedValue({
      fileName: 'stored.png',
      mimeType: 'image/png',
      bytes: 2048,
    }),
    read: jest.fn(),
  };

  const plan = {
    amountDue: 5000,
    currency: 'DZD',
    periodMonths: 1,
  } as unknown as BillingPlanService;

  const service = new PaymentsService(
    prisma as unknown as PrismaService,
    subscriptions as unknown as SubscriptionsService,
    proofs as unknown as PaymentProofsService,
    plan,
  );

  return { service, prisma, tx, subscriptions, proofs, subscription };
}

const file = { buffer: Buffer.from('x'), size: 1 };

describe('PaymentsService.submit', () => {
  it('prices the payment from the plan, never from the request', async () => {
    const { service, tx } = buildHarness();

    const view = await service.submit(RESTAURANT_ID, OWNER, file, {});

    const [created] = tx.payment.create.mock.calls[0];
    expect(created.data.amount.toString()).toBe('5000');
    expect(created.data.currency).toBe('DZD');
    // The only status a submission can produce. Activation is the
    // admin's route, not this one.
    expect(created.data.status).toBe(PaymentStatus.PENDING);
    expect(view.status).toBe(PaymentStatus.PENDING);
  });

  it('activates nothing — a receipt is evidence, not a payment', async () => {
    const { service, subscriptions } = buildHarness();

    await service.submit(RESTAURANT_ID, OWNER, file, {});

    expect(subscriptions.extendPaidPeriod).not.toHaveBeenCalled();
    expect(subscriptions.record).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        type: SubscriptionEventType.PAYMENT_SUBMITTED,
      }),
    );
  });

  it('refuses a second submission while one is still awaiting review', async () => {
    const { service, prisma, proofs } = buildHarness();
    prisma.payment.findFirst.mockResolvedValue(buildPayment());

    await expect(
      service.submit(RESTAURANT_ID, OWNER, file, {}),
    ).rejects.toThrow(ConflictException);
    // And no file is written for the refused attempt.
    expect(proofs.store).not.toHaveBeenCalled();
  });

  it('refuses a transaction reference that has already been used', async () => {
    const { service, prisma } = buildHarness();
    prisma.payment.findFirst
      // No pending payment...
      .mockResolvedValueOnce(null)
      // ...but this reference was submitted before.
      .mockResolvedValueOnce(buildPayment({ status: PaymentStatus.APPROVED }));

    await expect(
      service.submit(RESTAURANT_ID, OWNER, file, {
        transactionReference: 'EDH-123456',
      }),
    ).rejects.toThrow(ConflictException);
  });
});

describe('PaymentsService.approve', () => {
  it('marks the payment approved and extends the paid period by a month', async () => {
    const { service, tx, subscriptions } = buildHarness();

    await service.approve('payment-1', ADMIN, NOW);

    expect(tx.payment.updateMany).toHaveBeenCalledWith({
      // Compare-and-set on PENDING: two admins clicking Approve produce
      // one approval, not two months.
      where: { id: 'payment-1', status: PaymentStatus.PENDING },
      data: {
        status: PaymentStatus.APPROVED,
        reviewedById: ADMIN.id,
        reviewedAt: NOW,
        rejectionReason: null,
      },
    });

    const [, , until] = subscriptions.extendPaidPeriod.mock.calls[0];
    expect(until.toISOString()).toBe('2026-09-17T12:00:00.000Z');
  });

  it('keeps the unused days when a paying restaurant renews early', async () => {
    const { service, subscriptions } = buildHarness({
      subscription: buildSubscription({
        status: SubscriptionStatus.ACTIVE,
        startedAt: new Date('2026-07-24T12:00:00Z'),
        expiresAt: new Date('2026-08-24T12:00:00Z'),
      }),
    });

    await service.approve('payment-1', ADMIN, NOW);

    const [, , until] = subscriptions.extendPaidPeriod.mock.calls[0];
    // A month from the *existing* expiry, not from today — paying on
    // time must never cost days.
    expect(until.toISOString()).toBe('2026-09-24T12:00:00.000Z');
  });

  it('refuses to review a payment twice', async () => {
    const { service, prisma } = buildHarness();
    prisma.payment.findUnique.mockResolvedValue(
      buildPayment({ status: PaymentStatus.APPROVED }),
    );

    await expect(service.approve('payment-1', ADMIN, NOW)).rejects.toThrow(
      ConflictException,
    );
  });

  it('404s on a payment that does not exist', async () => {
    const { service, prisma } = buildHarness();
    prisma.payment.findUnique.mockResolvedValue(null);

    await expect(service.approve('nope', ADMIN, NOW)).rejects.toThrow(
      NotFoundException,
    );
  });
});

describe('PaymentsService.reject', () => {
  it('records the reason, the reviewer, and changes nothing about the subscription', async () => {
    const { service, tx, subscriptions } = buildHarness();

    await service.reject('payment-1', ADMIN, 'Receipt is unreadable', NOW);

    expect(tx.payment.updateMany).toHaveBeenCalledWith({
      where: { id: 'payment-1', status: PaymentStatus.PENDING },
      data: {
        status: PaymentStatus.REJECTED,
        reviewedById: ADMIN.id,
        reviewedAt: NOW,
        rejectionReason: 'Receipt is unreadable',
      },
    });
    expect(subscriptions.extendPaidPeriod).not.toHaveBeenCalled();
    expect(subscriptions.record).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        type: SubscriptionEventType.PAYMENT_REJECTED,
        detail: 'Receipt is unreadable',
        actor: ADMIN,
      }),
    );
  });
});

describe('PaymentsService.findForRestaurantOrThrow', () => {
  it('folds tenancy into the existence check', async () => {
    const { service, prisma } = buildHarness();
    prisma.payment.findFirst.mockResolvedValue(null);

    await expect(
      service.findForRestaurantOrThrow('other-restaurant', 'payment-1'),
    ).rejects.toThrow(NotFoundException);

    expect(prisma.payment.findFirst).toHaveBeenCalledWith({
      where: { id: 'payment-1', restaurantId: 'other-restaurant' },
    });
  });
});
