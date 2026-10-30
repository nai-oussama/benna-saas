import { INestApplication } from '@nestjs/common';
import { StaffRole } from '@prisma/client';
import {
  createClient,
  REALTIME_SUBSCRIBE_STATES,
  RealtimeChannel,
} from '@supabase/supabase-js';
import request from 'supertest';
import { App } from 'supertest/types';
import { CUSTOMER_SESSION_COOKIE_NAME } from '../src/customer-session/customer-session.service';
import { createTestPrismaClient } from './utils/prisma-client';
import { createTestApp } from './utils/test-app';
import {
  TenantFixture,
  seedTenant,
  teardownTenant,
} from './utils/tenant-fixtures';

function cookiePair(response: request.Response, name: string): string {
  const setCookie = (response.headers['set-cookie'] ?? []) as unknown as
    string[] | undefined;
  const header = (setCookie ?? []).find((entry) =>
    entry.startsWith(`${name}=`),
  );

  if (!header) {
    throw new Error(`Expected a Set-Cookie header for "${name}"`);
  }

  return header.split(';')[0];
}

interface Ticket {
  topic: string;
  expiresAt: string;
}

/**
 * "Realtime Updates (Scope Clarified)": the Kitchen Dashboard hears about
 * new/updated orders for its own restaurant only; a customer's
 * order-status view hears about its own order only.
 *
 * End to end through the real Supabase Realtime service: tickets come
 * from this API, and the listener subscribes exactly as the browser does
 * — with the public anon key and nothing else.
 *
 * Requires a reachable Postgres with migrations applied, and Realtime
 * enabled on the Supabase project in SUPABASE_URL.
 */
describe('Realtime (e2e)', () => {
  let app: INestApplication<App>;
  const prisma = createTestPrismaClient();
  const supabase = createClient(
    process.env.SUPABASE_URL ?? '',
    process.env.SUPABASE_ANON_KEY ?? '',
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
  let tenant: TenantFixture;
  let managerToken: string;
  let menuItemId: string;
  let qrToken: string;
  const channels: RealtimeChannel[] = [];

  /**
   * Subscribes to a ticket's topic and resolves with the first payload of
   * `event` — or rejects after a timeout, so a broadcast that never
   * arrives fails the test instead of hanging it.
   */
  async function listen(
    topic: string,
    event: string,
    timeoutMs = 10000,
  ): Promise<() => Promise<unknown>> {
    const received: unknown[] = [];
    const waiters: ((payload: unknown) => void)[] = [];
    const channel = supabase
      .channel(topic)
      .on('broadcast', { event }, ({ payload }) => {
        const waiter = waiters.shift();
        if (waiter) {
          waiter(payload);
        } else {
          received.push(payload);
        }
      });
    channels.push(channel);

    await new Promise<void>((resolve, reject) => {
      channel.subscribe((status) => {
        if (status === REALTIME_SUBSCRIBE_STATES.SUBSCRIBED) resolve();
        if (
          status === REALTIME_SUBSCRIBE_STATES.CHANNEL_ERROR ||
          status === REALTIME_SUBSCRIBE_STATES.TIMED_OUT
        ) {
          reject(new Error(`Realtime subscribe failed: ${status}`));
        }
      });
    });

    return () =>
      received.length > 0
        ? Promise.resolve(received.shift())
        : new Promise((resolve, reject) => {
            const timer = setTimeout(
              () => reject(new Error(`Timed out waiting for "${event}"`)),
              timeoutMs,
            );
            waiters.push((payload) => {
              clearTimeout(timer);
              resolve(payload);
            });
          });
  }

  function staffTicket(restaurantId: string) {
    return request(app.getHttpServer())
      .post(`/api/v1/restaurants/${restaurantId}/realtime-ticket`)
      .set('Authorization', `Bearer ${managerToken}`);
  }

  beforeAll(async () => {
    app = await createTestApp();

    tenant = await seedTenant(prisma, 'RT', StaffRole.MANAGER);

    const loginResponse = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: tenant.user.email, password: tenant.user.password });
    managerToken = (loginResponse.body as { data: { accessToken: string } })
      .data.accessToken;

    const category = await prisma.category.create({
      data: { restaurantId: tenant.restaurant.id, name: 'Mains' },
    });
    const menuItem = await prisma.menuItem.create({
      data: {
        restaurantId: tenant.restaurant.id,
        categoryId: category.id,
        name: 'Soup',
        price: '5.00',
      },
    });
    menuItemId = menuItem.id;

    const table = await prisma.table.findUniqueOrThrow({
      where: { id: tenant.table.id },
    });
    qrToken = table.qrToken;
  });

  afterEach(async () => {
    for (const channel of channels.splice(0)) {
      await supabase.removeChannel(channel);
    }
  });

  afterAll(async () => {
    await teardownTenant(prisma, tenant);
    await prisma.$disconnect();
    await app.close();
  });

  it('delivers order:created to the restaurant feed, and order:updated to both the feed and the customer order', async () => {
    const kitchen = (await staffTicket(tenant.restaurant.id).expect(200))
      .body as { data: Ticket };
    const nextOrderCreated = await listen(kitchen.data.topic, 'order:created');
    const nextKitchenUpdate = await listen(kitchen.data.topic, 'order:updated');

    const scanResponse = await request(app.getHttpServer()).post(
      `/api/v1/qr/${qrToken}/scan`,
    );
    const sessionCookie = cookiePair(
      scanResponse,
      CUSTOMER_SESSION_COOKIE_NAME,
    );

    await request(app.getHttpServer())
      .post('/api/v1/cart/items')
      .set('Cookie', sessionCookie)
      .send({ menuItemId });

    const placeResponse = await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Cookie', sessionCookie);
    expect(placeResponse.status).toBe(201);
    const orderId = (placeResponse.body as { data: { id: string } }).data.id;

    expect(await nextOrderCreated()).toEqual({ id: tenant.restaurant.id });

    const customer = (
      await request(app.getHttpServer())
        .post(`/api/v1/realtime/orders/${orderId}/ticket`)
        .set('Cookie', sessionCookie)
        .expect(200)
    ).body as { data: Ticket };
    const nextCustomerUpdate = await listen(
      customer.data.topic,
      'order:updated',
    );

    const statusResponse = await request(app.getHttpServer())
      .patch(
        `/api/v1/restaurants/${tenant.restaurant.id}/orders/${orderId}/status`,
      )
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ status: 'ACCEPTED' });
    expect(statusResponse.status).toBe(200);

    const [kitchenEvent, customerEvent] = await Promise.all([
      nextKitchenUpdate(),
      nextCustomerUpdate(),
    ]);
    expect(kitchenEvent).toEqual({ id: tenant.restaurant.id });
    expect(customerEvent).toEqual({ id: orderId });
  }, 40000);

  it("refuses a staff ticket for another restaurant's feed", async () => {
    await staffTicket('00000000-0000-4000-8000-000000000000').expect(404);
  });

  it('refuses a customer ticket without a session cookie', async () => {
    await request(app.getHttpServer())
      .post(
        '/api/v1/realtime/orders/00000000-0000-4000-8000-000000000000/ticket',
      )
      .expect(401);
  });

  it("refuses a customer ticket for an order the session didn't place", async () => {
    const scanResponse = await request(app.getHttpServer()).post(
      `/api/v1/qr/${qrToken}/scan`,
    );

    await request(app.getHttpServer())
      .post(
        '/api/v1/realtime/orders/00000000-0000-4000-8000-000000000000/ticket',
      )
      .set('Cookie', cookiePair(scanResponse, CUSTOMER_SESSION_COOKIE_NAME))
      .expect(404);
  });
});
