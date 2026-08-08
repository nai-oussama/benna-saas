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
 * End-to-end customer flow: scan QR -> browse menu -> manage cart. Covers
 * the "View menu / Search menu / Browse categories / Add items to cart /
 * Remove items / Increase quantity / Decrease quantity" Customer
 * permissions, plus the cross-tenant and cross-session isolation rules
 * specific to the cart (see CartService/CustomerSessionGuard).
 *
 * Requires a reachable Postgres with migrations applied.
 */
describe('Customer menu + cart (e2e)', () => {
  let app: INestApplication<App>;
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
  });
  let tenant: TenantFixture;
  let otherTenant: TenantFixture;
  let categoryId: string;
  let availableItemId: string;
  let sessionCookie: string;

  beforeAll(async () => {
    app = await createTestApp();

    tenant = await seedTenant(prisma, 'Cust', StaffRole.MANAGER);
    otherTenant = await seedTenant(prisma, 'CustOther', StaffRole.MANAGER);

    const category = await prisma.category.create({
      data: { restaurantId: tenant.restaurant.id, name: 'Mains' },
    });
    categoryId = category.id;

    const availableItem = await prisma.menuItem.create({
      data: {
        restaurantId: tenant.restaurant.id,
        categoryId,
        name: 'Cheeseburger',
        description: 'With fries',
        price: '8.50',
        available: true,
      },
    });
    availableItemId = availableItem.id;

    await prisma.menuItem.create({
      data: {
        restaurantId: tenant.restaurant.id,
        categoryId,
        name: 'Sold Out Special',
        price: '12.00',
        available: false,
      },
    });

    await prisma.menuItem.create({
      data: {
        restaurantId: tenant.restaurant.id,
        categoryId,
        name: 'Retired Dish',
        price: '6.00',
        deletedAt: new Date(),
      },
    });

    const table = await prisma.table.findUniqueOrThrow({
      where: { id: tenant.table.id },
    });
    const scanResponse = await request(app.getHttpServer()).post(
      `/api/v1/qr/${table.qrToken}/scan`,
    );
    sessionCookie = cookiePair(scanResponse, CUSTOMER_SESSION_COOKIE_NAME);
  });

  afterAll(async () => {
    await teardownTenant(prisma, tenant);
    await teardownTenant(prisma, otherTenant);
    await prisma.$disconnect();
    await app.close();
  });

  describe('Menu view', () => {
    it('rejects requests with no customer session cookie', async () => {
      const response = await request(app.getHttpServer()).get('/api/v1/menu');

      expect(response.status).toBe(401);
    });

    it('shows only available, non-deleted items — never staff Bearer auth required', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/v1/menu')
        .set('Cookie', sessionCookie);

      expect(response.status).toBe(200);
      const categories = (
        response.body as {
          data: { id: string; name: string; items: { name: string }[] }[];
        }
      ).data;
      const mains = categories.find((c) => c.id === categoryId);
      const itemNames = mains?.items.map((item) => item.name) ?? [];
      expect(itemNames).toContain('Cheeseburger');
      expect(itemNames).not.toContain('Sold Out Special');
      expect(itemNames).not.toContain('Retired Dish');
    });

    it('supports a search filter', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/v1/menu?search=cheese')
        .set('Cookie', sessionCookie);

      expect(response.status).toBe(200);
      const categories = (
        response.body as { data: { items: { name: string }[] }[] }
      ).data;
      const allItems = categories.flatMap((c) => c.items.map((i) => i.name));
      expect(allItems).toEqual(['Cheeseburger']);
    });
  });

  describe('Cart', () => {
    it('rejects requests with no customer session cookie', async () => {
      const response = await request(app.getHttpServer()).get('/api/v1/cart');

      expect(response.status).toBe(401);
    });

    it('starts empty', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/v1/cart')
        .set('Cookie', sessionCookie);

      expect(response.status).toBe(200);
      const cart = (
        response.body as { data: { items: unknown[]; totalPrice: string } }
      ).data;
      expect(cart.items).toEqual([]);
    });

    it('rejects adding a menu item from a different restaurant', async () => {
      const otherCategory = await prisma.category.create({
        data: { restaurantId: otherTenant.restaurant.id, name: 'Other Mains' },
      });
      const otherItem = await prisma.menuItem.create({
        data: {
          restaurantId: otherTenant.restaurant.id,
          categoryId: otherCategory.id,
          name: 'Not Yours',
          price: '3.00',
        },
      });

      const response = await request(app.getHttpServer())
        .post('/api/v1/cart/items')
        .set('Cookie', sessionCookie)
        .send({ menuItemId: otherItem.id });

      expect(response.status).toBe(404);
    });

    it('rejects adding a currently unavailable item', async () => {
      const unavailable = await prisma.menuItem.findFirstOrThrow({
        where: { restaurantId: tenant.restaurant.id, available: false },
      });

      const response = await request(app.getHttpServer())
        .post('/api/v1/cart/items')
        .set('Cookie', sessionCookie)
        .send({ menuItemId: unavailable.id });

      expect(response.status).toBe(409);
    });

    let cartItemId: string;

    it('adds an item, then increments its quantity on re-add instead of duplicating the line', async () => {
      const firstAdd = await request(app.getHttpServer())
        .post('/api/v1/cart/items')
        .set('Cookie', sessionCookie)
        .send({ menuItemId: availableItemId, notes: 'no pickles' });
      expect(firstAdd.status).toBe(201);
      cartItemId = (firstAdd.body as { data: { id: string } }).data.id;

      const secondAdd = await request(app.getHttpServer())
        .post('/api/v1/cart/items')
        .set('Cookie', sessionCookie)
        .send({ menuItemId: availableItemId, quantity: 2 });
      expect(secondAdd.status).toBe(201);
      const secondAddBody = (
        secondAdd.body as { data: { id: string; quantity: number } }
      ).data;
      expect(secondAddBody.id).toBe(cartItemId);
      expect(secondAddBody.quantity).toBe(3);
    });

    it('reflects quantity/price/total correctly, with notes preserved from the first add', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/v1/cart')
        .set('Cookie', sessionCookie);

      const cart = (
        response.body as {
          data: {
            items: {
              id: string;
              quantity: number;
              notes: string | null;
              lineTotal: string;
            }[];
            totalPrice: string;
            itemCount: number;
          };
        }
      ).data;
      const line = cart.items.find((item) => item.id === cartItemId);
      expect(line?.quantity).toBe(3);
      expect(line?.notes).toBe('no pickles');
      expect(line?.lineTotal).toBe('25.5');
      expect(cart.totalPrice).toBe('25.5');
      expect(cart.itemCount).toBe(3);
    });

    it('updates quantity via PATCH', async () => {
      const response = await request(app.getHttpServer())
        .patch(`/api/v1/cart/items/${cartItemId}`)
        .set('Cookie', sessionCookie)
        .send({ quantity: 1 });

      expect(response.status).toBe(200);
      expect(
        (response.body as { data: { quantity: number } }).data.quantity,
      ).toBe(1);
    });

    it('removes an item via DELETE', async () => {
      const deleteResponse = await request(app.getHttpServer())
        .delete(`/api/v1/cart/items/${cartItemId}`)
        .set('Cookie', sessionCookie);
      expect(deleteResponse.status).toBe(204);

      const cartResponse = await request(app.getHttpServer())
        .get('/api/v1/cart')
        .set('Cookie', sessionCookie);
      expect(
        (cartResponse.body as { data: { items: unknown[] } }).data.items,
      ).toEqual([]);
    });

    it('keeps two sessions scanning the same table fully isolated from each other', async () => {
      const table = await prisma.table.findUniqueOrThrow({
        where: { id: tenant.table.id },
      });
      const secondScan = await request(app.getHttpServer()).post(
        `/api/v1/qr/${table.qrToken}/scan`,
      );
      const secondSessionCookie = cookiePair(
        secondScan,
        CUSTOMER_SESSION_COOKIE_NAME,
      );

      await request(app.getHttpServer())
        .post('/api/v1/cart/items')
        .set('Cookie', sessionCookie)
        .send({ menuItemId: availableItemId });

      const secondSessionCart = await request(app.getHttpServer())
        .get('/api/v1/cart')
        .set('Cookie', secondSessionCookie);

      expect(
        (secondSessionCart.body as { data: { items: unknown[] } }).data.items,
      ).toEqual([]);
    });
  });
});
