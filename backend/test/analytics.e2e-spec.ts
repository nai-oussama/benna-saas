import { INestApplication } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, StaffRole } from '@prisma/client';
import request from 'supertest';
import { App } from 'supertest/types';
import { CUSTOMER_SESSION_COOKIE_NAME } from '../src/customer-session/customer-session.service';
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
 * Manager Dashboard: today's revenue/orders count/average order value,
 * monthly revenue, best-selling items — all scoped to PAID orders only,
 * plus the Kitchen-Staff-forbidden and cross-tenant isolation rules.
 *
 * Requires a reachable Postgres with migrations applied.
 */
describe('Analytics / Manager Dashboard (e2e)', () => {
  let app: INestApplication<App>;
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
  });
  let tenantA: TenantFixture;
  let tenantB: TenantFixture;
  let kitchenA: FixtureUser;
  let managerTokenA: string;
  let managerTokenB: string;
  let kitchenTokenA: string;
  let qrToken: string;
  let pizzaId: string;
  let saladId: string;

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

  async function placeAndPayOrder(
    items: { menuItemId: string; quantity: number }[],
  ): Promise<string> {
    const sessionCookie = await scan();
    for (const item of items) {
      await request(app.getHttpServer())
        .post('/api/v1/cart/items')
        .set('Cookie', sessionCookie)
        .send(item);
    }
    const placeResponse = await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Cookie', sessionCookie);
    const orderId = (placeResponse.body as { data: { id: string } }).data.id;

    for (const status of ['ACCEPTED', 'PREPARING', 'READY', 'SERVED', 'PAID']) {
      await request(app.getHttpServer())
        .patch(
          `/api/v1/restaurants/${tenantA.restaurant.id}/orders/${orderId}/status`,
        )
        .set('Authorization', `Bearer ${managerTokenA}`)
        .send({ status });
    }

    return orderId;
  }

  beforeAll(async () => {
    app = await createTestApp();

    tenantA = await seedTenant(prisma, 'AnA', StaffRole.MANAGER);
    tenantB = await seedTenant(prisma, 'AnB', StaffRole.MANAGER);
    kitchenA = await seedAdditionalUser(
      prisma,
      tenantA.restaurant.id,
      'AnA',
      StaffRole.KITCHEN_STAFF,
    );
    managerTokenA = await login(tenantA.user.email, tenantA.user.password);
    managerTokenB = await login(tenantB.user.email, tenantB.user.password);
    kitchenTokenA = await login(kitchenA.email, kitchenA.password);

    const category = await prisma.category.create({
      data: { restaurantId: tenantA.restaurant.id, name: 'Mains' },
    });
    const pizza = await prisma.menuItem.create({
      data: {
        restaurantId: tenantA.restaurant.id,
        categoryId: category.id,
        name: 'Pizza',
        price: '10.00',
      },
    });
    pizzaId = pizza.id;
    const salad = await prisma.menuItem.create({
      data: {
        restaurantId: tenantA.restaurant.id,
        categoryId: category.id,
        name: 'Salad',
        price: '6.00',
      },
    });
    saladId = salad.id;

    const table = await prisma.table.findUniqueOrThrow({
      where: { id: tenantA.table.id },
    });
    qrToken = table.qrToken;

    // Two paid orders today: 2x Pizza ($20) and 1x Pizza + 1x Salad ($16).
    // Total paid revenue today: $36, across 2 orders -> average $18.
    await placeAndPayOrder([{ menuItemId: pizzaId, quantity: 2 }]);
    await placeAndPayOrder([
      { menuItemId: pizzaId, quantity: 1 },
      { menuItemId: saladId, quantity: 1 },
    ]);

    // A third order left unpaid (PENDING) — must not count toward revenue
    // or the orders count.
    const unpaidSessionCookie = await scan();
    await request(app.getHttpServer())
      .post('/api/v1/cart/items')
      .set('Cookie', unpaidSessionCookie)
      .send({ menuItemId: pizzaId, quantity: 5 });
    await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Cookie', unpaidSessionCookie);
  });

  afterAll(async () => {
    await teardownTenant(prisma, tenantA);
    await teardownTenant(prisma, tenantB);
    await prisma.$disconnect();
    await app.close();
  });

  it('rejects requests with no token', async () => {
    const response = await request(app.getHttpServer()).get(
      `/api/v1/restaurants/${tenantA.restaurant.id}/analytics/dashboard`,
    );

    expect(response.status).toBe(401);
  });

  it('forbids Kitchen Staff — "View analytics" is not in their permission list', async () => {
    const response = await request(app.getHttpServer())
      .get(`/api/v1/restaurants/${tenantA.restaurant.id}/analytics/dashboard`)
      .set('Authorization', `Bearer ${kitchenTokenA}`);

    expect(response.status).toBe(403);
  });

  it("returns 404 for another tenant's manager", async () => {
    const response = await request(app.getHttpServer())
      .get(`/api/v1/restaurants/${tenantA.restaurant.id}/analytics/dashboard`)
      .set('Authorization', `Bearer ${managerTokenB}`);

    expect(response.status).toBe(404);
  });

  it('computes revenue/count/average from only the PAID orders, excluding the pending one', async () => {
    const response = await request(app.getHttpServer())
      .get(`/api/v1/restaurants/${tenantA.restaurant.id}/analytics/dashboard`)
      .set('Authorization', `Bearer ${managerTokenA}`);

    expect(response.status).toBe(200);
    const dashboard = (
      response.body as {
        data: {
          todaysRevenue: string;
          todaysOrdersCount: number;
          averageOrderValue: string;
          monthlyRevenue: string;
          bestSellingItems: { name: string; quantitySold: number }[];
          worstSellingItems: { name: string; quantitySold: number }[];
        };
      }
    ).data;

    expect(dashboard.todaysRevenue).toBe('36');
    expect(dashboard.todaysOrdersCount).toBe(2);
    expect(dashboard.averageOrderValue).toBe('18');
    expect(Number(dashboard.monthlyRevenue)).toBeGreaterThanOrEqual(36);

    const pizzaEntry = dashboard.bestSellingItems.find(
      (item) => item.name === 'Pizza',
    );
    expect(pizzaEntry?.quantitySold).toBe(3);
    expect(dashboard.bestSellingItems[0].name).toBe('Pizza');
  });

  it('returns an empty/zeroed dashboard for a restaurant with no orders', async () => {
    const response = await request(app.getHttpServer())
      .get(`/api/v1/restaurants/${tenantB.restaurant.id}/analytics/dashboard`)
      .set('Authorization', `Bearer ${managerTokenB}`);

    expect(response.status).toBe(200);
    const dashboard = (
      response.body as {
        data: {
          todaysRevenue: string;
          todaysOrdersCount: number;
          bestSellingItems: unknown[];
        };
      }
    ).data;
    expect(dashboard.todaysRevenue).toBe('0');
    expect(dashboard.todaysOrdersCount).toBe(0);
    expect(dashboard.bestSellingItems).toEqual([]);
  });
});
