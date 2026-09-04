import { INestApplication } from '@nestjs/common';
import { StaffRole } from '@prisma/client';
import request from 'supertest';
import { App } from 'supertest/types';
import { RestaurantsService } from '../src/restaurants/restaurants.service';
import {
  TenantFixture,
  seedTenant,
  teardownTenant,
  teardownUsers,
} from './utils/tenant-fixtures';
import { createTestPrismaClient } from './utils/prisma-client';
import { createTestApp } from './utils/test-app';

/**
 * HTTP-level extension of the Phase 0 tenant-isolation baseline
 * (test/tenant-isolation.e2e-spec.ts), now that Restaurant CRUD gives us
 * real endpoints to exercise end-to-end — the concrete case
 * PROJECT_REQUIREMENTS.md calls out: "Manager A's valid JWT cannot fetch
 * Restaurant B's ... even by guessing IDs." Every future feature module's
 * e2e suite should add its own version of this.
 *
 * Requires a reachable Postgres with migrations applied.
 */
describe('Restaurants (e2e)', () => {
  let app: INestApplication<App>;
  const prisma = createTestPrismaClient();
  let tenantA: TenantFixture;
  let tenantB: TenantFixture;
  let ownerTokenA: string;

  async function login(email: string, password: string): Promise<string> {
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password });

    return (response.body as { data: { accessToken: string } }).data
      .accessToken;
  }

  beforeAll(async () => {
    app = await createTestApp();

    tenantA = await seedTenant(prisma, 'A', StaffRole.OWNER);
    tenantB = await seedTenant(prisma, 'B', StaffRole.OWNER);

    ownerTokenA = await login(tenantA.user.email, tenantA.user.password);
  });

  afterAll(async () => {
    await teardownTenant(prisma, tenantA);
    await teardownTenant(prisma, tenantB);
    await prisma.$disconnect();
    await app.close();
  });

  it('rejects requests with no token', async () => {
    const response = await request(app.getHttpServer()).get(
      `/api/v1/restaurants/${tenantA.restaurant.id}`,
    );

    expect(response.status).toBe(401);
  });

  it("returns an Owner's own restaurant", async () => {
    const response = await request(app.getHttpServer())
      .get(`/api/v1/restaurants/${tenantA.restaurant.id}`)
      .set('Authorization', `Bearer ${ownerTokenA}`);

    expect(response.status).toBe(200);
    expect((response.body as { data: { id: string } }).data.id).toBe(
      tenantA.restaurant.id,
    );
  });

  it('returns 404 (never 200 or 403) when fetching another restaurant by a guessed ID', async () => {
    const response = await request(app.getHttpServer())
      .get(`/api/v1/restaurants/${tenantB.restaurant.id}`)
      .set('Authorization', `Bearer ${ownerTokenA}`);

    expect(response.status).toBe(404);
  });

  it('returns 404 when updating another restaurant by a guessed ID', async () => {
    const response = await request(app.getHttpServer())
      .patch(`/api/v1/restaurants/${tenantB.restaurant.id}`)
      .set('Authorization', `Bearer ${ownerTokenA}`)
      .send({ name: 'Hijacked Name' });

    expect(response.status).toBe(404);

    const stillOriginal = await prisma.restaurant.findUnique({
      where: { id: tenantB.restaurant.id },
    });
    expect(stillOriginal?.name).toBe(tenantB.restaurant.name);
  });

  it('lets an Owner update their own restaurant', async () => {
    const response = await request(app.getHttpServer())
      .patch(`/api/v1/restaurants/${tenantA.restaurant.id}`)
      .set('Authorization', `Bearer ${ownerTokenA}`)
      .send({ name: 'A Restaurant (renamed)' });

    expect(response.status).toBe(200);
    expect((response.body as { data: { name: string } }).data.name).toBe(
      'A Restaurant (renamed)',
    );
  });

  it('forbids a Manager from updating a restaurant even their own', async () => {
    const managerTenant = await seedTenant(prisma, 'C', StaffRole.MANAGER);
    const managerToken = await login(
      managerTenant.user.email,
      managerTenant.user.password,
    );

    const response = await request(app.getHttpServer())
      .patch(`/api/v1/restaurants/${managerTenant.restaurant.id}`)
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ name: 'Manager Should Not Be Able To Do This' });

    expect(response.status).toBe(403);

    await teardownTenant(prisma, managerTenant);
  });

  it('forbids a non-admin from listing all restaurants', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/restaurants')
      .set('Authorization', `Bearer ${ownerTokenA}`);

    expect(response.status).toBe(403);
  });

  /**
   * The regression behind "Internal server error" when deleting a
   * restaurant that had ever taken an order.
   *
   * `DELETE FROM restaurants` alone fails with
   * `order_items_menuItemId_fkey`. The path is indirect: `menu_items`
   * cascade from the restaurant, `order_items` reference them under
   * `Restrict`, and Restrict is checked *immediately* — so it fires even
   * though those same rows were about to be removed by the `orders`
   * cascade moments later.
   *
   * Note that test teardown has always known this (see teardownTenant,
   * which clears orders by hand for exactly this reason). The production
   * delete path did not, which is why the bug only ever appeared against
   * a restaurant with real history — and never in a suite whose tenants
   * had none.
   *
   * Exercised through the service rather than the HTTP route so it does
   * not need a SYSTEM_ADMIN session; the FK behaviour under test belongs
   * to the database, and this is the closest a test gets to it.
   */
  it('deletes a restaurant that has order history', async () => {
    const doomed = await seedTenant(
      prisma,
      'delete-with-orders',
      StaffRole.OWNER,
    );
    // Captured before the delete: the restaurant cascade takes the user
    // rows with it, and with them the only record of which Supabase
    // identities this fixture owns.
    const owned = await prisma.user.findMany({
      where: { restaurantId: doomed.restaurant.id },
      select: { id: true },
    });

    try {
      const category = await prisma.category.create({
        data: { restaurantId: doomed.restaurant.id, name: 'Mains' },
      });
      const menuItem = await prisma.menuItem.create({
        data: {
          restaurantId: doomed.restaurant.id,
          categoryId: category.id,
          name: 'Couscous',
          price: '12.00',
        },
      });
      const table = await prisma.table.create({
        data: { restaurantId: doomed.restaurant.id, tableNumber: 'D1' },
      });
      const order = await prisma.order.create({
        data: {
          restaurantId: doomed.restaurant.id,
          tableId: table.id,
          total: '12.00',
          items: {
            create: [
              {
                menuItemId: menuItem.id,
                name: menuItem.name,
                price: '12.00',
                quantity: 1,
              },
            ],
          },
        },
      });

      await app.get(RestaurantsService).remove(doomed.restaurant.id);

      expect(
        await prisma.restaurant.findUnique({
          where: { id: doomed.restaurant.id },
        }),
      ).toBeNull();
      // The order history went with it — which the schema already
      // specified via Restaurant.orders being onDelete: Cascade. This
      // asserts it rather than leaving it implied, because it is the
      // consequence an operator needs to know about.
      expect(
        await prisma.order.findUnique({ where: { id: order.id } }),
      ).toBeNull();
      expect(
        await prisma.orderItem.count({ where: { orderId: order.id } }),
      ).toBe(0);
    } finally {
      // The rows are already cascaded; this clears the Supabase
      // identities, which nothing in Postgres reaches.
      await teardownUsers(prisma, owned);
    }
  });
});
