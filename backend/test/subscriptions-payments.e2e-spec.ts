import { rm } from 'node:fs/promises';
import { INestApplication } from '@nestjs/common';
import { PaymentStatus, StaffRole, SubscriptionStatus } from '@prisma/client';
import request from 'supertest';
import { App } from 'supertest/types';
import { data, errorMessage } from './utils/response';
import { createTestPrismaClient } from './utils/prisma-client';
import {
  FixtureUser,
  TenantFixture,
  seedAdditionalUser,
  seedSystemAdmin,
  seedTenant,
  teardownTenant,
} from './utils/tenant-fixtures';
import { createTestApp } from './utils/test-app';

// A real 1x1 PNG, so the receipt passes the same byte-signature check a
// genuine screenshot would.
const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

const PROOF_DIR =
  process.env.PAYMENT_PROOF_DIR ?? './private-uploads/payment-proofs';

interface PaymentBody {
  id: string;
  restaurantId: string;
  amount: string;
  currency: string;
  method: string;
  status: PaymentStatus;
  transactionReference: string | null;
  hasProof: boolean;
  rejectionReason: string | null;
  reviewedAt: string | null;
}

/**
 * Manual EDahabia payments: submit a receipt, wait for a human, and only
 * then get access.
 *
 * The property the whole suite is built around is that **uploading an
 * image activates nothing**. Everything else here — the amount coming
 * from the plan rather than the request, the 403 an Owner gets on the
 * admin routes, the 404 one restaurant gets for another's receipt — is
 * in service of that one sentence being true no matter which way a
 * client pushes on it.
 *
 * Requires a reachable Postgres with migrations applied.
 */
describe('Subscription payments (e2e)', () => {
  let app: INestApplication<App>;
  const prisma = createTestPrismaClient();

  let tenant: TenantFixture;
  let otherTenant: TenantFixture;
  let manager: FixtureUser;
  let admin: FixtureUser;

  let ownerToken: string;
  let otherOwnerToken: string;
  let managerToken: string;
  let adminToken: string;

  const storedProofs: string[] = [];

  async function login(email: string, password: string): Promise<string> {
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password })
      .expect(200);

    return data<{ accessToken: string }>(response).accessToken;
  }

  /** Submits a receipt as the Owner and remembers the file for cleanup. */
  async function submitReceipt(
    token: string,
    fields: Record<string, string> = {},
  ) {
    let pending = request(app.getHttpServer())
      .post('/api/v1/subscriptions/payments')
      .set('Authorization', `Bearer ${token}`)
      .attach('file', PNG_1X1, 'receipt.png');

    for (const [key, value] of Object.entries(fields)) {
      pending = pending.field(key, value);
    }

    const response = await pending;

    if (response.status === 201) {
      const payment = await prisma.payment.findUnique({
        where: { id: data<PaymentBody>(response).id },
        select: { proofFileName: true },
      });
      if (payment) {
        storedProofs.push(payment.proofFileName);
      }
    }

    return response;
  }

  /** Clears the queue between tests — one pending payment at a time is
   * a rule this suite deliberately bumps into once, on purpose. */
  async function clearPayments(): Promise<void> {
    await prisma.payment.deleteMany({
      where: {
        restaurantId: { in: [tenant.restaurant.id, otherTenant.restaurant.id] },
      },
    });
  }

  beforeAll(async () => {
    // Throttling off: this suite makes more writes in a few seconds
    // than the per-route budgets allow in an hour, and those budgets are
    // asserted where they belong (see CreateTestAppOptions.throttling).
    app = await createTestApp({ throttling: false });

    // Expired on purpose: this is the restaurant that has to pay, which
    // is the only interesting state to submit a payment from.
    tenant = await seedTenant(prisma, 'Billing', StaffRole.OWNER, {
      subscription: {
        status: SubscriptionStatus.EXPIRED,
        startedAt: null,
        expiresAt: null,
      },
    });
    otherTenant = await seedTenant(prisma, 'BillingOther', StaffRole.OWNER);
    manager = await seedAdditionalUser(
      prisma,
      tenant.restaurant.id,
      'Billing',
      StaffRole.MANAGER,
    );
    admin = await seedSystemAdmin(prisma, 'BillingAdmin');

    ownerToken = await login(tenant.user.email, tenant.user.password);
    otherOwnerToken = await login(
      otherTenant.user.email,
      otherTenant.user.password,
    );
    managerToken = await login(manager.email, manager.password);
    adminToken = await login(admin.email, admin.password);
  });

  afterEach(async () => {
    await clearPayments();
    // Back to expired between tests: an approval in one test must not
    // silently satisfy the next one's premise.
    await prisma.subscription.update({
      where: { restaurantId: tenant.restaurant.id },
      data: {
        status: SubscriptionStatus.EXPIRED,
        startedAt: null,
        expiresAt: null,
      },
    });
  });

  afterAll(async () => {
    for (const fileName of storedProofs) {
      await rm(`${PROOF_DIR}/${fileName}`, { force: true });
    }
    await prisma.user.delete({ where: { id: admin.id } });
    await teardownTenant(prisma, tenant);
    await teardownTenant(prisma, otherTenant);
    await prisma.$disconnect();
    await app.close();
  });

  describe('the plan', () => {
    it('quotes PRO at 5,000 DZD a month with the official payment instructions', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/v1/subscriptions/plan')
        .set('Authorization', `Bearer ${ownerToken}`)
        .expect(200);

      const plan = data<{
        code: string;
        price: number;
        currency: string;
        periodMonths: number;
        trialDays: number;
        method: string;
        instructions: { accountName: string; accountNumber: string };
      }>(response);

      expect(plan).toMatchObject({
        code: 'PRO',
        price: 5000,
        currency: 'DZD',
        periodMonths: 1,
        trialDays: 15,
        method: 'EDAHABIA',
      });
      expect(plan.instructions.accountName).toBeTruthy();
      expect(plan.instructions.accountNumber).toBeTruthy();
    });
  });

  describe('submitting a receipt', () => {
    it('creates a PENDING payment priced from the plan, and activates nothing', async () => {
      const response = await submitReceipt(ownerToken, {
        transactionReference: 'EDH-100001',
      });

      expect(response.status).toBe(201);
      const payment = data<PaymentBody>(response);

      expect(payment).toMatchObject({
        status: PaymentStatus.PENDING,
        // From BillingPlanService, not from anything the client sent.
        amount: '5000',
        currency: 'DZD',
        method: 'EDAHABIA',
        transactionReference: 'EDH-100001',
        hasProof: true,
        reviewedAt: null,
      });

      // The subscription is exactly where it was. An image is evidence.
      const subscription = await prisma.subscription.findUnique({
        where: { restaurantId: tenant.restaurant.id },
      });
      expect(subscription?.status).toBe(SubscriptionStatus.EXPIRED);
      expect(subscription?.expiresAt).toBeNull();
    });

    it('ignores an amount, currency or status the client tries to send', async () => {
      // forbidNonWhitelisted means these are rejected outright rather
      // than quietly dropped — which is the stronger behaviour: the
      // client is told its lever does not exist.
      const response = await submitReceipt(ownerToken, {
        amount: '1',
        status: 'APPROVED',
      });

      expect(response.status).toBe(400);
      expect(errorMessage(response)).toMatch(/should not exist|property/i);

      expect(
        await prisma.payment.count({
          where: { restaurantId: tenant.restaurant.id },
        }),
      ).toBe(0);
    });

    it('refuses a file that is not really an image', async () => {
      const response = await request(app.getHttpServer())
        .post('/api/v1/subscriptions/payments')
        .set('Authorization', `Bearer ${ownerToken}`)
        .attach(
          'file',
          Buffer.from('<html><script>alert(1)</script>'),
          'receipt.png',
        );

      expect(response.status).toBe(400);
      expect(errorMessage(response)).toMatch(/PNG, JPEG or WebP/);
    });

    it('refuses a submission with no receipt attached', async () => {
      const response = await request(app.getHttpServer())
        .post('/api/v1/subscriptions/payments')
        .set('Authorization', `Bearer ${ownerToken}`)
        .field('transactionReference', 'EDH-100002');

      expect(response.status).toBe(400);
    });

    it('allows only one payment awaiting review at a time', async () => {
      await submitReceipt(ownerToken);
      const second = await submitReceipt(ownerToken);

      expect(second.status).toBe(409);
      expect(errorMessage(second)).toMatch(/already awaiting review/i);
    });

    it('refuses a transaction reference that was already submitted', async () => {
      const first = await submitReceipt(ownerToken, {
        transactionReference: 'EDH-DUPLICATE',
      });
      expect(first.status).toBe(201);

      await request(app.getHttpServer())
        .post(`/api/v1/admin/payments/${data<PaymentBody>(first).id}/approve`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      const second = await submitReceipt(ownerToken, {
        transactionReference: 'EDH-DUPLICATE',
      });

      expect(second.status).toBe(409);
      expect(errorMessage(second)).toMatch(/already been submitted/i);
    });

    /**
     * The abuse the per-restaurant check could not see: one real
     * transfer, claimed by two different restaurants. A reference
     * identifies a single movement of money in EDahabia's records, so
     * the second claim is false however genuine the receipt image looks
     * to the admin reading the queue.
     */
    it('refuses a transaction reference already claimed by another restaurant', async () => {
      const first = await submitReceipt(ownerToken, {
        transactionReference: 'EDH-CROSS-TENANT',
      });
      expect(first.status).toBe(201);

      const second = await submitReceipt(otherOwnerToken, {
        transactionReference: 'EDH-CROSS-TENANT',
      });

      expect(second.status).toBe(409);
      expect(errorMessage(second)).toMatch(/already been submitted/i);
      // Never names the restaurant that claimed it — that would let one
      // Owner probe another tenant's payment activity.
      expect(errorMessage(second)).not.toMatch(/restaurant/i);
    });

    it('is closed to every role but the Owner', async () => {
      // A Manager runs the restaurant; they do not pay for it.
      const response = await submitReceipt(managerToken);

      expect(response.status).toBe(403);
    });
  });

  describe('admin review', () => {
    it('approves a payment and activates the subscription for a month', async () => {
      const submitted = data<PaymentBody>(await submitReceipt(ownerToken));

      const queue = await request(app.getHttpServer())
        .get('/api/v1/admin/payments?status=PENDING')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(
        data<PaymentBody[]>(queue).some((p) => p.id === submitted.id),
      ).toBe(true);

      const approved = await request(app.getHttpServer())
        .post(`/api/v1/admin/payments/${submitted.id}/approve`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(data<PaymentBody>(approved)).toMatchObject({
        status: PaymentStatus.APPROVED,
        rejectionReason: null,
      });

      const stored = await prisma.payment.findUnique({
        where: { id: submitted.id },
      });
      // Who decided, and when.
      expect(stored?.reviewedById).toBe(admin.id);
      expect(stored?.reviewedAt).not.toBeNull();

      const subscription = await prisma.subscription.findUnique({
        where: { restaurantId: tenant.restaurant.id },
      });
      expect(subscription?.status).toBe(SubscriptionStatus.ACTIVE);
      expect(subscription?.startedAt).not.toBeNull();
      expect(subscription?.expiresAt).not.toBeNull();

      // Roughly a month out — the exact calendar arithmetic has its own
      // unit tests; what matters here is that it is a month and not a
      // day or a year.
      const days =
        ((subscription?.expiresAt as Date).getTime() - Date.now()) /
        (24 * 60 * 60 * 1000);
      expect(days).toBeGreaterThan(27);
      expect(days).toBeLessThan(32);

      const events = await prisma.subscriptionEvent.findMany({
        where: { paymentId: submitted.id },
        select: { type: true, actorId: true, actorEmail: true },
      });
      expect(events.map((event) => event.type)).toEqual(
        expect.arrayContaining([
          'PAYMENT_SUBMITTED',
          'PAYMENT_APPROVED',
          'SUBSCRIPTION_ACTIVATED',
        ]),
      );
      // The audit trail names the admin who approved it, and keeps the
      // address even if the account is later deleted.
      const approval = events.find(
        (event) => event.type === 'PAYMENT_APPROVED',
      );
      expect(approval?.actorId).toBe(admin.id);
      expect(approval?.actorEmail).toBe(admin.email);
    });

    it('rejects with a reason the owner can read, and changes nothing about the subscription', async () => {
      const submitted = data<PaymentBody>(await submitReceipt(ownerToken));

      const rejected = await request(app.getHttpServer())
        .post(`/api/v1/admin/payments/${submitted.id}/reject`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ reason: 'The receipt is unreadable — please re-send it.' })
        .expect(200);

      expect(data<PaymentBody>(rejected)).toMatchObject({
        status: PaymentStatus.REJECTED,
        rejectionReason: 'The receipt is unreadable — please re-send it.',
      });

      const subscription = await prisma.subscription.findUnique({
        where: { restaurantId: tenant.restaurant.id },
      });
      expect(subscription?.status).toBe(SubscriptionStatus.EXPIRED);

      // The Owner sees the reason on their own subscription view...
      const mine = await request(app.getHttpServer())
        .get('/api/v1/subscriptions/me')
        .set('Authorization', `Bearer ${ownerToken}`)
        .expect(200);
      expect(
        data<{
          latestPayment: PaymentBody;
          pendingPayment: PaymentBody | null;
        }>(mine),
      ).toMatchObject({
        pendingPayment: null,
        latestPayment: {
          status: PaymentStatus.REJECTED,
          rejectionReason: 'The receipt is unreadable — please re-send it.',
        },
      });

      // ...and the rejection frees the slot for a better receipt.
      const retry = await submitReceipt(ownerToken);
      expect(retry.status).toBe(201);
    });

    it('insists on a usable rejection reason', async () => {
      const submitted = data<PaymentBody>(await submitReceipt(ownerToken));

      const response = await request(app.getHttpServer())
        .post(`/api/v1/admin/payments/${submitted.id}/reject`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ reason: 'no' });

      expect(response.status).toBe(400);
    });

    it('refuses to review the same payment twice', async () => {
      const submitted = data<PaymentBody>(await submitReceipt(ownerToken));

      await request(app.getHttpServer())
        .post(`/api/v1/admin/payments/${submitted.id}/approve`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      const again = await request(app.getHttpServer())
        .post(`/api/v1/admin/payments/${submitted.id}/approve`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(again.status).toBe(409);
    });
  });

  describe('who may do what', () => {
    it('refuses an Owner every admin route, including for their own payment', async () => {
      const submitted = data<PaymentBody>(await submitReceipt(ownerToken));

      // Their own restaurant, their own receipt — and still no. There is
      // exactly one role that can turn money into access.
      // Built lazily, one at a time: supertest starts (and closes) an
      // ephemeral server per request, so constructing several up front
      // and awaiting them afterwards races against its own teardown.
      const calls = [
        () =>
          request(app.getHttpServer())
            .get('/api/v1/admin/payments')
            .set('Authorization', `Bearer ${ownerToken}`),
        () =>
          request(app.getHttpServer())
            .post(`/api/v1/admin/payments/${submitted.id}/approve`)
            .set('Authorization', `Bearer ${ownerToken}`),
        () =>
          request(app.getHttpServer())
            .post(`/api/v1/admin/payments/${submitted.id}/reject`)
            .set('Authorization', `Bearer ${ownerToken}`)
            .send({ reason: 'I approve of myself' }),
      ];

      for (const call of calls) {
        expect((await call()).status).toBe(403);
      }

      const stored = await prisma.payment.findUnique({
        where: { id: submitted.id },
      });
      expect(stored?.status).toBe(PaymentStatus.PENDING);
    });

    it('refuses an unauthenticated caller outright', async () => {
      await request(app.getHttpServer())
        .get('/api/v1/admin/payments')
        .expect(401);
      await request(app.getHttpServer())
        .get('/api/v1/subscriptions/me')
        .expect(401);
    });

    it('never shows one restaurant another restaurant’s payments', async () => {
      const submitted = data<PaymentBody>(await submitReceipt(ownerToken));

      // The neighbouring Owner's own list is empty...
      const theirList = await request(app.getHttpServer())
        .get('/api/v1/subscriptions/payments')
        .set('Authorization', `Bearer ${otherOwnerToken}`)
        .expect(200);
      expect(data<PaymentBody[]>(theirList)).toEqual([]);

      // ...and the id they somehow learned is a 404, not a 403: whether
      // a payment exists in someone else's restaurant is itself none of
      // their business.
      await request(app.getHttpServer())
        .get(`/api/v1/subscriptions/payments/${submitted.id}/proof`)
        .set('Authorization', `Bearer ${otherOwnerToken}`)
        .expect(404);
    });
  });

  describe('the receipt itself', () => {
    it('is served to its own Owner and to an admin, and to nobody else', async () => {
      const submitted = data<PaymentBody>(await submitReceipt(ownerToken));

      for (const token of [ownerToken, adminToken]) {
        const url =
          token === adminToken
            ? `/api/v1/admin/payments/${submitted.id}/proof`
            : `/api/v1/subscriptions/payments/${submitted.id}/proof`;

        const response = await request(app.getHttpServer())
          .get(url)
          .set('Authorization', `Bearer ${token}`)
          .expect(200);

        expect(response.headers['content-type']).toContain('image/png');
        // A receipt shows a card number and an amount; it must not sit
        // in a shared cache the way a menu photo happily can.
        expect(response.headers['cache-control']).toContain('no-store');
        expect(response.headers['x-content-type-options']).toBe('nosniff');
        expect(Buffer.from(response.body as Buffer).equals(PNG_1X1)).toBe(true);
      }
    });

    it('is not reachable without a token, and not from the public uploads mount', async () => {
      const submitted = data<PaymentBody>(await submitReceipt(ownerToken));
      const stored = await prisma.payment.findUnique({
        where: { id: submitted.id },
        select: { proofFileName: true },
      });

      await request(app.getHttpServer())
        .get(`/api/v1/subscriptions/payments/${submitted.id}/proof`)
        .expect(401);

      // The file lives outside the statically-served directory entirely,
      // so even its exact name gets nothing.
      await request(app.getHttpServer())
        .get(`/uploads/${stored?.proofFileName}`)
        .expect(404);
    });
  });
});
