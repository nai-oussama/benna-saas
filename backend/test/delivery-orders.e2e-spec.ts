import { INestApplication } from '@nestjs/common';
import { OrderStatus, OrderType, StaffRole } from '@prisma/client';
import request from 'supertest';
import { App } from 'supertest/types';
import {
  TenantFixture,
  seedTenant,
  teardownTenant,
} from './utils/tenant-fixtures';
import { createTestPrismaClient } from './utils/prisma-client';
import { createTestApp } from './utils/test-app';

interface OrderBody {
  id: string;
  type: OrderType;
  status: OrderStatus;
  tableId: string | null;
  customerSessionId: string | null;
  customerName: string | null;
  customerPhone: string | null;
  deliveryAddress: string | null;
  total: string;
  items: { name: string; price: string; quantity: number }[];
}

const VALID_DETAILS = {
  customerName: 'Yasmine B.',
  customerPhone: '+213 555 01 02 03',
  deliveryAddress: '12 Rue Didouche Mourad, Alger Centre',
};

/**
 * Placing a delivery order from the public listing: no staff token, no QR
 * scan, no session cookie. Requires a reachable Postgres with migrations
 * applied.
 */
describe('Delivery orders (e2e)', () => {
  let app: INestApplication<App>;
  const prisma = createTestPrismaClient();

  let delivering: TenantFixture;
  let showcaseOnly: TenantFixture;
  let burgerId: string;
  let friesId: string;
  let soldOutId: string;
  let otherRestaurantItemId: string;
  let staffToken: string;
  let placedOrder: OrderBody;

  function url(restaurantId: string): string {
    return `/api/v1/discover/restaurants/${restaurantId}/delivery-orders`;
  }

  beforeAll(async () => {
    app = await createTestApp();

    delivering = await seedTenant(prisma, 'DeliveryOn', StaffRole.MANAGER);
    showcaseOnly = await seedTenant(prisma, 'DeliveryOff', StaffRole.MANAGER);

    await prisma.restaurant.update({
      where: { id: delivering.restaurant.id },
      data: { deliveryEnabled: true },
    });

    const category = await prisma.category.create({
      data: { restaurantId: delivering.restaurant.id, name: 'Mains' },
    });
    const burger = await prisma.menuItem.create({
      data: {
        restaurantId: delivering.restaurant.id,
        categoryId: category.id,
        name: 'Burger',
        price: '8.50',
      },
    });
    const fries = await prisma.menuItem.create({
      data: {
        restaurantId: delivering.restaurant.id,
        categoryId: category.id,
        name: 'Fries',
        price: '3.00',
      },
    });
    const soldOut = await prisma.menuItem.create({
      data: {
        restaurantId: delivering.restaurant.id,
        categoryId: category.id,
        name: 'Sold Out Special',
        price: '12.00',
        available: false,
      },
    });
    burgerId = burger.id;
    friesId = fries.id;
    soldOutId = soldOut.id;

    const otherCategory = await prisma.category.create({
      data: { restaurantId: showcaseOnly.restaurant.id, name: 'Mains' },
    });
    const otherItem = await prisma.menuItem.create({
      data: {
        restaurantId: showcaseOnly.restaurant.id,
        categoryId: otherCategory.id,
        name: "Someone Else's Dish",
        price: '5.00',
      },
    });
    otherRestaurantItemId = otherItem.id;

    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        email: delivering.user.email,
        password: delivering.user.password,
      });
    staffToken = (login.body as { data: { accessToken: string } }).data
      .accessToken;

    const placed = await request(app.getHttpServer())
      .post(url(delivering.restaurant.id))
      .send({
        items: [
          { menuItemId: burgerId, quantity: 2 },
          { menuItemId: friesId, quantity: 1, notes: 'extra salt' },
        ],
        ...VALID_DETAILS,
      });

    expect(placed.status).toBe(201);
    placedOrder = (placed.body as { data: OrderBody }).data;
  });

  afterAll(async () => {
    // Orders reference menu items with onDelete: Restrict, so the order
    // rows this suite created have to go before the restaurant cascade.
    await prisma.order.deleteMany({
      where: {
        restaurantId: {
          in: [delivering.restaurant.id, showcaseOnly.restaurant.id],
        },
      },
    });
    await teardownTenant(prisma, delivering);
    await teardownTenant(prisma, showcaseOnly);
    await prisma.$disconnect();
    await app.close();
  });

  it('places an order with no token, no cookie and no table', () => {
    // Placed once in beforeAll and asserted on across the next few tests:
    // POSTs here are rate-limited per IP by design (see
    // DeliveryOrdersController), and a suite that places a fresh order per
    // test spends that budget on itself and 429s.
    expect(placedOrder.type).toBe(OrderType.DELIVERY);
    expect(placedOrder.status).toBe(OrderStatus.PENDING);
    expect(placedOrder.tableId).toBeNull();
    expect(placedOrder.customerSessionId).toBeNull();
    expect(placedOrder.customerName).toBe(VALID_DETAILS.customerName);
    expect(placedOrder.deliveryAddress).toBe(VALID_DETAILS.deliveryAddress);
    // 2 x 8.50 + 1 x 3.00, priced from the menu.
    expect(Number(placedOrder.total)).toBeCloseTo(20, 2);
    expect(placedOrder.items).toHaveLength(2);
  });

  it('shows up in the restaurant’s own kitchen queue', async () => {
    const queue = await request(app.getHttpServer())
      .get(`/api/v1/restaurants/${delivering.restaurant.id}/orders/kitchen`)
      .set('Authorization', `Bearer ${staffToken}`);

    expect(queue.status).toBe(200);
    const ids = (queue.body as { data: OrderBody[] }).data.map((o) => o.id);
    expect(ids).toContain(placedOrder.id);
  });

  it('moves through the normal status flow despite having no table', async () => {
    // The dine-in path syncs Table.status here; a delivery order must
    // skip that rather than blow up on a null tableId.
    const accepted = await request(app.getHttpServer())
      .patch(
        `/api/v1/restaurants/${delivering.restaurant.id}/orders/${placedOrder.id}/status`,
      )
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ status: OrderStatus.ACCEPTED });

    expect(accepted.status).toBe(200);
    expect((accepted.body as { data: OrderBody }).data.status).toBe(
      OrderStatus.ACCEPTED,
    );
  });

  it('refuses a restaurant that is listed as showcase-only', async () => {
    const response = await request(app.getHttpServer())
      .post(url(showcaseOnly.restaurant.id))
      .send({
        items: [{ menuItemId: otherRestaurantItemId, quantity: 1 }],
        ...VALID_DETAILS,
      });

    expect(response.status).toBe(409);
  });

  it('refuses an item that is marked unavailable', async () => {
    const response = await request(app.getHttpServer())
      .post(url(delivering.restaurant.id))
      .send({
        items: [{ menuItemId: soldOutId, quantity: 1 }],
        ...VALID_DETAILS,
      });

    expect(response.status).toBe(409);
  });

  it("refuses an item from another restaurant's menu", async () => {
    const response = await request(app.getHttpServer())
      .post(url(delivering.restaurant.id))
      .send({
        items: [
          { menuItemId: burgerId, quantity: 1 },
          { menuItemId: otherRestaurantItemId, quantity: 1 },
        ],
        ...VALID_DETAILS,
      });

    expect(response.status).toBe(409);
  });

  it('ignores a price sent by the client', async () => {
    const response = await request(app.getHttpServer())
      .post(url(delivering.restaurant.id))
      .send({
        items: [{ menuItemId: burgerId, quantity: 1, price: '0.01' }],
        total: '0.01',
        ...VALID_DETAILS,
      });

    // forbidNonWhitelisted rejects the smuggled fields outright rather
    // than quietly dropping them.
    expect(response.status).toBe(400);
  });

  it('requires contact details — there is nobody to call otherwise', async () => {
    const response = await request(app.getHttpServer())
      .post(url(delivering.restaurant.id))
      .send({ items: [{ menuItemId: burgerId, quantity: 1 }] });

    expect(response.status).toBe(400);
    const messages = (response.body as { message: string[] }).message;
    // Each missing field is named, not just the first one that failed.
    expect(messages.join(' ')).toMatch(/customerName/);
    expect(messages.join(' ')).toMatch(/customerPhone/);
    expect(messages.join(' ')).toMatch(/deliveryAddress/);
  });

  it('rejects an empty basket', async () => {
    const response = await request(app.getHttpServer())
      .post(url(delivering.restaurant.id))
      .send({ items: [], ...VALID_DETAILS });

    expect(response.status).toBe(400);
  });

  it('rejects a nonsense quantity', async () => {
    const response = await request(app.getHttpServer())
      .post(url(delivering.restaurant.id))
      .send({
        items: [{ menuItemId: burgerId, quantity: 0 }],
        ...VALID_DETAILS,
      });

    expect(response.status).toBe(400);
  });

  it('is not readable back over any public route', async () => {
    // The customer's name, phone and home address are on this row — a
    // bare UUID must not be enough to read them back.
    const unauthenticated = await request(app.getHttpServer()).get(
      `/api/v1/restaurants/${delivering.restaurant.id}/orders/${placedOrder.id}`,
    );
    expect(unauthenticated.status).toBe(401);

    const asCustomer = await request(app.getHttpServer()).get(
      `/api/v1/orders/${placedOrder.id}`,
    );
    expect(asCustomer.status).toBe(401);
  });
});
