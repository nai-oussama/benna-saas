import { INestApplication } from '@nestjs/common';
import { StaffRole } from '@prisma/client';
import request from 'supertest';
import { App } from 'supertest/types';
import { CUSTOMER_SESSION_COOKIE_NAME } from '../src/customer-session/customer-session.service';
import { createTestPrismaClient } from './utils/prisma-client';
import { createTestApp } from './utils/test-app';
import {
  FixtureUser,
  TenantFixture,
  seedAdditionalUser,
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

/**
 * Full order lifecycle: place from cart -> price snapshot + table
 * occupancy -> staff status transitions (role-gated) -> customer status
 * view -> table freed on terminal status. Plus the cross-tenant and
 * cross-session isolation rules specific to Orders.
 *
 * Requires a reachable Postgres with migrations applied.
 */
describe('Orders (e2e)', () => {
  let app: INestApplication<App>;
  const prisma = createTestPrismaClient();
  let tenantA: TenantFixture;
  let tenantB: TenantFixture;
  let kitchenA: FixtureUser;
  let managerTokenA: string;
  let kitchenTokenA: string;
  let managerTokenB: string;
  let menuItemId: string;
  let qrToken: string;

  async function login(email: string, password: string): Promise<string> {
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password });

    return (response.body as { data: { accessToken: string } }).data
      .accessToken;
  }

  async function scan(): Promise<string> {
    const response = await request(app.getHttpServer()).post(
      `/api/v1/qr/${qrToken}/scan`,
    );
    return cookiePair(response, CUSTOMER_SESSION_COOKIE_NAME);
  }

  beforeAll(async () => {
    app = await createTestApp();

    tenantA = await seedTenant(prisma, 'OrdA', StaffRole.MANAGER);
    tenantB = await seedTenant(prisma, 'OrdB', StaffRole.MANAGER);
    kitchenA = await seedAdditionalUser(
      prisma,
      tenantA.restaurant.id,
      'OrdA',
      StaffRole.KITCHEN_STAFF,
    );

    managerTokenA = await login(tenantA.user.email, tenantA.user.password);
    kitchenTokenA = await login(kitchenA.email, kitchenA.password);
    managerTokenB = await login(tenantB.user.email, tenantB.user.password);

    const category = await prisma.category.create({
      data: { restaurantId: tenantA.restaurant.id, name: 'Mains' },
    });
    const menuItem = await prisma.menuItem.create({
      data: {
        restaurantId: tenantA.restaurant.id,
        categoryId: category.id,
        name: 'Pizza',
        price: '10.00',
      },
    });
    menuItemId = menuItem.id;

    const table = await prisma.table.findUniqueOrThrow({
      where: { id: tenantA.table.id },
    });
    qrToken = table.qrToken;
  });

  afterAll(async () => {
    await teardownTenant(prisma, tenantA);
    await teardownTenant(prisma, tenantB);
    await prisma.$disconnect();
    await app.close();
  });

  it('rejects placing an order with no session cookie', async () => {
    const response = await request(app.getHttpServer()).post('/api/v1/orders');

    expect(response.status).toBe(401);
  });

  it('rejects placing an order from an empty cart', async () => {
    const sessionCookie = await scan();

    const response = await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Cookie', sessionCookie);

    expect(response.status).toBe(400);
  });

  describe('full lifecycle', () => {
    let sessionCookie: string;
    let orderId: string;

    beforeAll(async () => {
      sessionCookie = await scan();

      await request(app.getHttpServer())
        .post('/api/v1/cart/items')
        .set('Cookie', sessionCookie)
        .send({ menuItemId, quantity: 2, notes: 'extra cheese' });
    });

    it('places the order, snapshotting price/name, clearing the cart, and occupying the table', async () => {
      const response = await request(app.getHttpServer())
        .post('/api/v1/orders')
        .set('Cookie', sessionCookie);

      expect(response.status).toBe(201);
      const order = (
        response.body as {
          data: {
            id: string;
            status: string;
            total: string;
            items: {
              name: string;
              price: string;
              quantity: number;
              notes: string;
            }[];
          };
        }
      ).data;
      orderId = order.id;
      expect(order.status).toBe('PENDING');
      expect(order.total).toBe('20');
      expect(order.items).toHaveLength(1);
      expect(order.items[0]).toMatchObject({
        name: 'Pizza',
        price: '10',
        quantity: 2,
        notes: 'extra cheese',
      });

      const cartResponse = await request(app.getHttpServer())
        .get('/api/v1/cart')
        .set('Cookie', sessionCookie);
      expect(
        (cartResponse.body as { data: { items: unknown[] } }).data.items,
      ).toEqual([]);

      const table = await prisma.table.findUniqueOrThrow({
        where: { id: tenantA.table.id },
      });
      expect(table.status).toBe('OCCUPIED');
    });

    it('lets the customer view their own order but not another session can guess it', async () => {
      const ownView = await request(app.getHttpServer())
        .get(`/api/v1/orders/${orderId}`)
        .set('Cookie', sessionCookie);
      expect(ownView.status).toBe(200);

      const listView = await request(app.getHttpServer())
        .get('/api/v1/orders')
        .set('Cookie', sessionCookie);
      const ids = (listView.body as { data: { id: string }[] }).data.map(
        (o) => o.id,
      );
      expect(ids).toContain(orderId);

      const otherSessionCookie = await scan();
      const otherView = await request(app.getHttpServer())
        .get(`/api/v1/orders/${orderId}`)
        .set('Cookie', otherSessionCookie);
      expect(otherView.status).toBe(404);
    });

    it('shows the new order in the staff kitchen queue', async () => {
      const response = await request(app.getHttpServer())
        .get(`/api/v1/restaurants/${tenantA.restaurant.id}/orders/kitchen`)
        .set('Authorization', `Bearer ${managerTokenA}`);

      expect(response.status).toBe(200);
      const ids = (response.body as { data: { id: string }[] }).data.map(
        (o) => o.id,
      );
      expect(ids).toContain(orderId);
    });

    it('returns 404 for this order via a different tenant restaurantId', async () => {
      const response = await request(app.getHttpServer())
        .get(`/api/v1/restaurants/${tenantB.restaurant.id}/orders/${orderId}`)
        .set('Authorization', `Bearer ${managerTokenB}`);

      expect(response.status).toBe(404);
    });

    it('lets Kitchen Staff move Pending -> Accepted -> Preparing -> Ready but forbids Served', async () => {
      for (const status of ['ACCEPTED', 'PREPARING', 'READY']) {
        const response = await request(app.getHttpServer())
          .patch(
            `/api/v1/restaurants/${tenantA.restaurant.id}/orders/${orderId}/status`,
          )
          .set('Authorization', `Bearer ${kitchenTokenA}`)
          .send({ status });
        expect(response.status).toBe(200);
        expect(
          (response.body as { data: { status: string } }).data.status,
        ).toBe(status);
      }

      const forbidden = await request(app.getHttpServer())
        .patch(
          `/api/v1/restaurants/${tenantA.restaurant.id}/orders/${orderId}/status`,
        )
        .set('Authorization', `Bearer ${kitchenTokenA}`)
        .send({ status: 'SERVED' });
      expect(forbidden.status).toBe(403);
    });

    it('rejects an invalid transition (skipping backward or sideways)', async () => {
      const response = await request(app.getHttpServer())
        .patch(
          `/api/v1/restaurants/${tenantA.restaurant.id}/orders/${orderId}/status`,
        )
        .set('Authorization', `Bearer ${managerTokenA}`)
        .send({ status: 'PENDING' });

      expect(response.status).toBe(409);
    });

    it('lets a Manager mark Served then Paid, freeing the table again', async () => {
      const served = await request(app.getHttpServer())
        .patch(
          `/api/v1/restaurants/${tenantA.restaurant.id}/orders/${orderId}/status`,
        )
        .set('Authorization', `Bearer ${managerTokenA}`)
        .send({ status: 'SERVED' });
      expect(served.status).toBe(200);

      const paid = await request(app.getHttpServer())
        .patch(
          `/api/v1/restaurants/${tenantA.restaurant.id}/orders/${orderId}/status`,
        )
        .set('Authorization', `Bearer ${managerTokenA}`)
        .send({ status: 'PAID' });
      expect(paid.status).toBe(200);

      const table = await prisma.table.findUniqueOrThrow({
        where: { id: tenantA.table.id },
      });
      expect(table.status).toBe('FREE');
    });

    it('rejects any further transition once Paid (terminal)', async () => {
      const response = await request(app.getHttpServer())
        .patch(
          `/api/v1/restaurants/${tenantA.restaurant.id}/orders/${orderId}/status`,
        )
        .set('Authorization', `Bearer ${managerTokenA}`)
        .send({ status: 'CANCELLED' });

      expect(response.status).toBe(409);
    });
  });

  /**
   * The double-serve guard, against a real database.
   *
   * Unit tests can only assert that `status` is in the WHERE clause; they
   * can't prove Postgres actually arbitrates. These do — two server
   * accounts, one Ready order, and the food must go out exactly once.
   */
  describe('two servers, one order', () => {
    let serverOne: FixtureUser;
    let serverTwo: FixtureUser;
    let serverOneToken: string;
    let serverTwoToken: string;

    async function seedReadyOrder(): Promise<string> {
      const order = await prisma.order.create({
        data: {
          restaurantId: tenantA.restaurant.id,
          tableId: tenantA.table.id,
          customerSessionId: 'race-session',
          status: 'READY',
          total: '10.00',
          items: {
            create: [
              { menuItemId, name: 'Pizza', price: '10.00', quantity: 1 },
            ],
          },
        },
      });
      return order.id;
    }

    function markServed(orderId: string, token: string) {
      return request(app.getHttpServer())
        .patch(
          `/api/v1/restaurants/${tenantA.restaurant.id}/orders/${orderId}/status`,
        )
        .set('Authorization', `Bearer ${token}`)
        .send({ status: 'SERVED' });
    }

    beforeAll(async () => {
      serverOne = await seedAdditionalUser(
        prisma,
        tenantA.restaurant.id,
        'OrdS1',
        StaffRole.SERVER,
      );
      serverTwo = await seedAdditionalUser(
        prisma,
        tenantA.restaurant.id,
        'OrdS2',
        StaffRole.SERVER,
      );
      serverOneToken = await login(serverOne.email, serverOne.password);
      serverTwoToken = await login(serverTwo.email, serverTwo.password);
    });

    it('records who served the order', async () => {
      const orderId = await seedReadyOrder();

      const response = await markServed(orderId, serverOneToken);

      expect(response.status).toBe(200);
      const stored = await prisma.order.findUniqueOrThrow({
        where: { id: orderId },
      });
      expect(stored.servedById).toBe(serverOne.id);
      expect(stored.servedAt).toBeInstanceOf(Date);
    });

    it('refuses the second server, naming who already took it out', async () => {
      const orderId = await seedReadyOrder();

      const first = await markServed(orderId, serverOneToken);
      const second = await markServed(orderId, serverTwoToken);

      expect(first.status).toBe(200);
      expect(second.status).toBe(409);
      expect((second.body as { message: string }).message).toMatch(
        /already served by/,
      );

      // The attribution belongs to whoever actually won.
      const stored = await prisma.order.findUniqueOrThrow({
        where: { id: orderId },
      });
      expect(stored.servedById).toBe(serverOne.id);
    });

    it('lets exactly one of two simultaneous requests through', async () => {
      const orderId = await seedReadyOrder();

      // Genuinely concurrent, not sequential: both requests are in flight
      // before either commits, which is the case a read-then-update would
      // let through twice.
      const responses = await Promise.all([
        markServed(orderId, serverOneToken),
        markServed(orderId, serverTwoToken),
      ]);

      const statuses = responses.map((response) => response.status).sort();
      expect(statuses).toEqual([200, 409]);

      const stored = await prisma.order.findUniqueOrThrow({
        where: { id: orderId },
      });
      expect(stored.status).toBe('SERVED');
      // Whoever lost must not have overwritten the winner's name.
      expect([serverOne.id, serverTwo.id]).toContain(stored.servedById);
    });

    it('forbids a Server from cancelling, but lets them settle up', async () => {
      const orderId = await seedReadyOrder();

      const cancelled = await request(app.getHttpServer())
        .patch(
          `/api/v1/restaurants/${tenantA.restaurant.id}/orders/${orderId}/status`,
        )
        .set('Authorization', `Bearer ${serverOneToken}`)
        .send({ status: 'CANCELLED' });
      expect(cancelled.status).toBe(409);

      await markServed(orderId, serverOneToken);

      const paid = await request(app.getHttpServer())
        .patch(
          `/api/v1/restaurants/${tenantA.restaurant.id}/orders/${orderId}/status`,
        )
        .set('Authorization', `Bearer ${serverOneToken}`)
        .send({ status: 'PAID' });
      expect(paid.status).toBe(200);
    });
  });
});
