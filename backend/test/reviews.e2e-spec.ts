import { INestApplication } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, StaffRole } from '@prisma/client';
import request from 'supertest';
import { App } from 'supertest/types';
import { CUSTOMER_SESSION_COOKIE_NAME } from '../src/customer-session/customer-session.service';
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

/**
 * Reviews: "tied to the customer session that placed the order" and
 * only reviewable "after order completion" (Paid). Plus the staff-facing
 * tenant-scoped listing.
 *
 * Requires a reachable Postgres with migrations applied.
 */
describe('Reviews (e2e)', () => {
  let app: INestApplication<App>;
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
  });
  let tenantA: TenantFixture;
  let tenantB: TenantFixture;
  let managerTokenA: string;
  let managerTokenB: string;
  let qrToken: string;
  let menuItemId: string;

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

  async function placeOrder(sessionCookie: string): Promise<string> {
    await request(app.getHttpServer())
      .post('/api/v1/cart/items')
      .set('Cookie', sessionCookie)
      .send({ menuItemId });
    const response = await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Cookie', sessionCookie);
    return (response.body as { data: { id: string } }).data.id;
  }

  async function markPaid(orderId: string): Promise<void> {
    for (const status of ['ACCEPTED', 'PREPARING', 'READY', 'SERVED', 'PAID']) {
      await request(app.getHttpServer())
        .patch(
          `/api/v1/restaurants/${tenantA.restaurant.id}/orders/${orderId}/status`,
        )
        .set('Authorization', `Bearer ${managerTokenA}`)
        .send({ status });
    }
  }

  beforeAll(async () => {
    app = await createTestApp();

    tenantA = await seedTenant(prisma, 'RevA', StaffRole.MANAGER);
    tenantB = await seedTenant(prisma, 'RevB', StaffRole.MANAGER);
    managerTokenA = await login(tenantA.user.email, tenantA.user.password);
    managerTokenB = await login(tenantB.user.email, tenantB.user.password);

    const category = await prisma.category.create({
      data: { restaurantId: tenantA.restaurant.id, name: 'Mains' },
    });
    const menuItem = await prisma.menuItem.create({
      data: {
        restaurantId: tenantA.restaurant.id,
        categoryId: category.id,
        name: 'Salad',
        price: '7.00',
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

  it('rejects reviewing an order before it has been paid', async () => {
    const sessionCookie = await scan();
    const orderId = await placeOrder(sessionCookie);

    const response = await request(app.getHttpServer())
      .post(`/api/v1/orders/${orderId}/review`)
      .set('Cookie', sessionCookie)
      .send({ rating: 5 });

    expect(response.status).toBe(409);
  });

  describe('after payment', () => {
    let sessionCookie: string;
    let orderId: string;

    beforeAll(async () => {
      sessionCookie = await scan();
      orderId = await placeOrder(sessionCookie);
      await markPaid(orderId);
    });

    it('rejects requests with no session cookie', async () => {
      const response = await request(app.getHttpServer())
        .post(`/api/v1/orders/${orderId}/review`)
        .send({ rating: 5 });

      expect(response.status).toBe(401);
    });

    it('lets the originating session leave a review', async () => {
      const response = await request(app.getHttpServer())
        .post(`/api/v1/orders/${orderId}/review`)
        .set('Cookie', sessionCookie)
        .send({ rating: 4, comment: 'Pretty good' });

      expect(response.status).toBe(201);
      const body = (
        response.body as { data: { rating: number; comment: string } }
      ).data;
      expect(body.rating).toBe(4);
      expect(body.comment).toBe('Pretty good');
    });

    it('lets the same session view its own review', async () => {
      const response = await request(app.getHttpServer())
        .get(`/api/v1/orders/${orderId}/review`)
        .set('Cookie', sessionCookie);

      expect(response.status).toBe(200);
      expect((response.body as { data: { rating: number } }).data.rating).toBe(
        4,
      );
    });

    it('rejects a second review for the same order', async () => {
      const response = await request(app.getHttpServer())
        .post(`/api/v1/orders/${orderId}/review`)
        .set('Cookie', sessionCookie)
        .send({ rating: 1 });

      expect(response.status).toBe(409);
    });

    it("returns 404 for another session trying to view or create a review for an order it didn't place", async () => {
      const otherSessionCookie = await scan();

      const viewResponse = await request(app.getHttpServer())
        .get(`/api/v1/orders/${orderId}/review`)
        .set('Cookie', otherSessionCookie);
      expect(viewResponse.status).toBe(404);

      const createResponse = await request(app.getHttpServer())
        .post(`/api/v1/orders/${orderId}/review`)
        .set('Cookie', otherSessionCookie)
        .send({ rating: 3 });
      expect(createResponse.status).toBe(404);
    });

    it('shows the review in the staff listing for the restaurant', async () => {
      const response = await request(app.getHttpServer())
        .get(`/api/v1/restaurants/${tenantA.restaurant.id}/reviews`)
        .set('Authorization', `Bearer ${managerTokenA}`);

      expect(response.status).toBe(200);
      const ids = (response.body as { data: { orderId: string }[] }).data.map(
        (review) => review.orderId,
      );
      expect(ids).toContain(orderId);
    });

    it("returns 404 for another tenant's staff listing this restaurant's reviews", async () => {
      const response = await request(app.getHttpServer())
        .get(`/api/v1/restaurants/${tenantA.restaurant.id}/reviews`)
        .set('Authorization', `Bearer ${managerTokenB}`);

      expect(response.status).toBe(404);
    });
  });
});
