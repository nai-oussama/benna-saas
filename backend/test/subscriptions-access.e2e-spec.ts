import { INestApplication } from '@nestjs/common';
import { StaffRole, SubscriptionStatus } from '@prisma/client';
import request from 'supertest';
import { App } from 'supertest/types';
import { SUBSCRIPTION_REQUIRED_CODE } from '../src/common/exceptions/subscription-required.exception';
import { data } from './utils/response';
import { createTestPrismaClient } from './utils/prisma-client';
import {
  TenantFixture,
  seedTenant,
  teardownTenant,
} from './utils/tenant-fixtures';
import { createTestApp } from './utils/test-app';

/**
 * What "expired" actually costs a restaurant — and, just as important,
 * what it does not.
 *
 * The rule from the plan is that an unpaid restaurant cannot use paid
 * functionality **but its data remains intact**. Those are two separate
 * claims and this suite tests both: the API refuses to act, and every
 * row is still exactly where it was, still readable the moment a payment
 * is approved.
 *
 * Requires a reachable Postgres with migrations applied.
 */
describe('Subscription access control (e2e)', () => {
  let app: INestApplication<App>;
  const prisma = createTestPrismaClient();

  let expired: TenantFixture;
  let active: TenantFixture;
  let expiredToken: string;
  let activeToken: string;
  let menuItemId: string;
  let orderId: string;

  async function login(email: string, password: string): Promise<string> {
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password })
      .expect(200);

    return data<{ accessToken: string }>(response).accessToken;
  }

  beforeAll(async () => {
    app = await createTestApp();

    expired = await seedTenant(prisma, 'Lapsed', StaffRole.OWNER, {
      subscription: {
        status: SubscriptionStatus.TRIAL,
        trialStartedAt: new Date('2026-01-01T00:00:00Z'),
        // Ended long ago; the stored status still says TRIAL, exactly as
        // it would in production where nothing sweeps the table.
        trialEndsAt: new Date('2026-01-16T00:00:00Z'),
        startedAt: null,
        expiresAt: null,
      },
    });
    active = await seedTenant(prisma, 'PaidUp', StaffRole.OWNER);

    // Real data, created before the lapse is noticed — this is what has
    // to survive.
    const category = await prisma.category.create({
      data: { restaurantId: expired.restaurant.id, name: 'Mains' },
    });
    const menuItem = await prisma.menuItem.create({
      data: {
        restaurantId: expired.restaurant.id,
        categoryId: category.id,
        name: 'Couscous',
        price: '1200.00',
      },
    });
    menuItemId = menuItem.id;

    const order = await prisma.order.create({
      data: {
        restaurantId: expired.restaurant.id,
        tableId: expired.table.id,
        customerSessionId: 'lapsed-session',
        total: '1200.00',
        items: {
          create: {
            menuItemId: menuItem.id,
            name: 'Couscous',
            price: '1200.00',
            quantity: 1,
          },
        },
      },
    });
    orderId = order.id;

    expiredToken = await login(expired.user.email, expired.user.password);
    activeToken = await login(active.user.email, active.user.password);
  });

  afterAll(async () => {
    await teardownTenant(prisma, expired);
    await teardownTenant(prisma, active);
    await prisma.$disconnect();
    await app.close();
  });

  it('lets the Owner sign in and reach billing while expired', async () => {
    // The one door that must never lock: an expired Owner has to be able
    // to get in and pay.
    const view = await request(app.getHttpServer())
      .get('/api/v1/subscriptions/me')
      .set('Authorization', `Bearer ${expiredToken}`)
      .expect(200);

    expect(data<{ status: string; entitled: boolean }>(view)).toMatchObject({
      status: 'EXPIRED',
      entitled: false,
    });

    await request(app.getHttpServer())
      .get('/api/v1/subscriptions/plan')
      .set('Authorization', `Bearer ${expiredToken}`)
      .expect(200);

    // And their own restaurant profile still loads — the dashboard shell
    // reads it on every page, including the subscription page.
    await request(app.getHttpServer())
      .get(`/api/v1/restaurants/${expired.restaurant.id}`)
      .set('Authorization', `Bearer ${expiredToken}`)
      .expect(200);
  });

  it('refuses paid staff functionality with a 402 that names the problem', async () => {
    // Lazily built: supertest starts and closes an ephemeral server per
    // request, so several constructed up front and awaited afterwards
    // race against its teardown (ECONNREFUSED, not a 402).
    const calls = [
      () =>
        request(app.getHttpServer())
          .get(`/api/v1/restaurants/${expired.restaurant.id}/orders`)
          .set('Authorization', `Bearer ${expiredToken}`),
      () =>
        request(app.getHttpServer())
          .get(`/api/v1/restaurants/${expired.restaurant.id}/menu-items`)
          .set('Authorization', `Bearer ${expiredToken}`),
      () =>
        request(app.getHttpServer())
          .post(`/api/v1/restaurants/${expired.restaurant.id}/categories`)
          .set('Authorization', `Bearer ${expiredToken}`)
          .send({ name: 'Desserts' }),
      () =>
        request(app.getHttpServer())
          .patch(`/api/v1/restaurants/${expired.restaurant.id}`)
          .set('Authorization', `Bearer ${expiredToken}`)
          .send({ name: 'Renamed While Expired' }),
    ];

    for (const call of calls) {
      const response = await call();

      expect(response.status).toBe(402);
      // A distinguishable code, so the frontend sends them to the
      // subscription page instead of showing a generic failure.
      expect((response.body as { error: string }).error).toBe(
        SUBSCRIPTION_REQUIRED_CODE,
      );
    }
  });

  it('stops customers scanning the QR code or placing orders', async () => {
    const scan = await request(app.getHttpServer()).post(
      `/api/v1/qr/${await qrTokenOf(expired.table.id)}/scan`,
    );

    expect(scan.status).toBe(402);
    // Worded for the diner holding the phone. The Owner's message names
    // the plan and the price; repeating that at a table would be both
    // confusing and none of the customer's business.
    const message = (scan.body as { message: string }).message;
    expect(message).toMatch(/ask a member of staff/i);
    expect(message).not.toMatch(/subscri/i);
  });

  it('keeps every row exactly where it was', async () => {
    // The refusals above changed nothing. This is the half of the
    // requirement that is easy to state and easy to break.
    expect(
      await prisma.menuItem.findUnique({ where: { id: menuItemId } }),
    ).not.toBeNull();
    expect(
      await prisma.order.findUnique({ where: { id: orderId } }),
    ).not.toBeNull();
    expect(await prisma.orderItem.count({ where: { orderId } })).toBe(1);

    const restaurant = await prisma.restaurant.findUnique({
      where: { id: expired.restaurant.id },
    });
    // Including the name the expired PATCH tried to change.
    expect(restaurant?.name).toBe(expired.restaurant.name);
  });

  it('leaves a paid-up restaurant completely untouched', async () => {
    await request(app.getHttpServer())
      .get(`/api/v1/restaurants/${active.restaurant.id}/orders`)
      .set('Authorization', `Bearer ${activeToken}`)
      .expect(200);
  });

  it('gives everything back the moment the subscription is current again', async () => {
    await prisma.subscription.update({
      where: { restaurantId: expired.restaurant.id },
      data: {
        status: SubscriptionStatus.ACTIVE,
        startedAt: new Date(),
        expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      },
    });

    await request(app.getHttpServer())
      .get(`/api/v1/restaurants/${expired.restaurant.id}/orders`)
      .set('Authorization', `Bearer ${expiredToken}`)
      .expect(200);

    const items = await request(app.getHttpServer())
      .get(`/api/v1/restaurants/${expired.restaurant.id}/menu-items`)
      .set('Authorization', `Bearer ${expiredToken}`)
      .expect(200);

    // The same menu item that was there before the lapse — nothing was
    // migrated, archived or recreated.
    expect(data<{ id: string }[]>(items).map((item) => item.id)).toContain(
      menuItemId,
    );
  });

  async function qrTokenOf(tableId: string): Promise<string> {
    const table = await prisma.table.findUnique({
      where: { id: tableId },
      select: { qrToken: true },
    });

    return table?.qrToken ?? '';
  }
});
