import { INestApplication } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, StaffRole } from '@prisma/client';
import request from 'supertest';
import { App } from 'supertest/types';
import { createTestApp } from './utils/test-app';
import {
  FixtureUser,
  TenantFixture,
  seedAdditionalUser,
  seedTenant,
  teardownTenant,
} from './utils/tenant-fixtures';

/**
 * HTTP-level cross-tenant + role coverage for MenuItem CRUD, mirroring
 * tables.e2e-spec.ts's pattern, plus soft-delete and availability-toggle
 * behavior specific to menu items.
 *
 * Requires a reachable Postgres with migrations applied.
 */
describe('MenuItems (e2e)', () => {
  let app: INestApplication<App>;
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
  });
  let tenantA: TenantFixture;
  let tenantB: TenantFixture;
  let kitchenA: FixtureUser;
  let managerTokenA: string;
  let kitchenTokenA: string;
  let categoryAId: string;
  let categoryBId: string;

  async function login(email: string, password: string): Promise<string> {
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password });

    return (response.body as { data: { accessToken: string } }).data
      .accessToken;
  }

  beforeAll(async () => {
    app = await createTestApp();

    tenantA = await seedTenant(prisma, 'MiA', StaffRole.MANAGER);
    tenantB = await seedTenant(prisma, 'MiB', StaffRole.MANAGER);
    kitchenA = await seedAdditionalUser(
      prisma,
      tenantA.restaurant.id,
      'MiA',
      StaffRole.KITCHEN_STAFF,
    );

    managerTokenA = await login(tenantA.user.email, tenantA.user.password);
    kitchenTokenA = await login(kitchenA.email, kitchenA.password);

    const categoryA = await prisma.category.create({
      data: { restaurantId: tenantA.restaurant.id, name: 'Mains' },
    });
    categoryAId = categoryA.id;

    const categoryB = await prisma.category.create({
      data: { restaurantId: tenantB.restaurant.id, name: 'Mains' },
    });
    categoryBId = categoryB.id;
  });

  afterAll(async () => {
    await teardownTenant(prisma, tenantA);
    await teardownTenant(prisma, tenantB);
    await prisma.$disconnect();
    await app.close();
  });

  it('rejects requests with no token', async () => {
    const response = await request(app.getHttpServer()).get(
      `/api/v1/restaurants/${tenantA.restaurant.id}/menu-items`,
    );

    expect(response.status).toBe(401);
  });

  it('lets a Manager create a menu item with a Decimal-safe price', async () => {
    const response = await request(app.getHttpServer())
      .post(`/api/v1/restaurants/${tenantA.restaurant.id}/menu-items`)
      .set('Authorization', `Bearer ${managerTokenA}`)
      .send({ name: 'Burger', price: 8.5, categoryId: categoryAId });

    expect(response.status).toBe(201);
    const created = (
      response.body as {
        data: { name: string; price: string; available: boolean };
      }
    ).data;
    expect(created.name).toBe('Burger');
    expect(created.price).toBe('8.5');
    expect(created.available).toBe(true);
  });

  it('rejects a categoryId belonging to a different restaurant', async () => {
    const response = await request(app.getHttpServer())
      .post(`/api/v1/restaurants/${tenantA.restaurant.id}/menu-items`)
      .set('Authorization', `Bearer ${managerTokenA}`)
      .send({ name: 'Should Fail', price: 5, categoryId: categoryBId });

    expect(response.status).toBe(404);
  });

  it("returns 404 when fetching another restaurant's menu item by a guessed ID", async () => {
    const otherItem = await prisma.menuItem.create({
      data: {
        restaurantId: tenantB.restaurant.id,
        categoryId: categoryBId,
        name: 'Other Tenant Item',
        price: '4.00',
      },
    });

    const response = await request(app.getHttpServer())
      .get(
        `/api/v1/restaurants/${tenantA.restaurant.id}/menu-items/${otherItem.id}`,
      )
      .set('Authorization', `Bearer ${managerTokenA}`);

    expect(response.status).toBe(404);
  });

  it('toggles availability via a plain PATCH', async () => {
    const item = await prisma.menuItem.create({
      data: {
        restaurantId: tenantA.restaurant.id,
        categoryId: categoryAId,
        name: 'Seasonal Soup',
        price: '6.00',
      },
    });

    const response = await request(app.getHttpServer())
      .patch(
        `/api/v1/restaurants/${tenantA.restaurant.id}/menu-items/${item.id}`,
      )
      .set('Authorization', `Bearer ${managerTokenA}`)
      .send({ available: false });

    expect(response.status).toBe(200);
    expect(
      (response.body as { data: { available: boolean } }).data.available,
    ).toBe(false);
  });

  it('soft-deletes: the item 404s via the API but the row survives with deletedAt set', async () => {
    const item = await prisma.menuItem.create({
      data: {
        restaurantId: tenantA.restaurant.id,
        categoryId: categoryAId,
        name: 'To Be Retired',
        price: '7.00',
      },
    });

    const deleteResponse = await request(app.getHttpServer())
      .delete(
        `/api/v1/restaurants/${tenantA.restaurant.id}/menu-items/${item.id}`,
      )
      .set('Authorization', `Bearer ${managerTokenA}`);
    expect(deleteResponse.status).toBe(204);

    const getResponse = await request(app.getHttpServer())
      .get(`/api/v1/restaurants/${tenantA.restaurant.id}/menu-items/${item.id}`)
      .set('Authorization', `Bearer ${managerTokenA}`);
    expect(getResponse.status).toBe(404);

    const rawRow = await prisma.menuItem.findUnique({ where: { id: item.id } });
    expect(rawRow).not.toBeNull();
    expect(rawRow?.deletedAt).not.toBeNull();
  });

  it('forbids Kitchen Staff from creating a menu item but allows reading', async () => {
    const readResponse = await request(app.getHttpServer())
      .get(`/api/v1/restaurants/${tenantA.restaurant.id}/menu-items`)
      .set('Authorization', `Bearer ${kitchenTokenA}`);
    expect(readResponse.status).toBe(200);

    const createResponse = await request(app.getHttpServer())
      .post(`/api/v1/restaurants/${tenantA.restaurant.id}/menu-items`)
      .set('Authorization', `Bearer ${kitchenTokenA}`)
      .send({ name: 'Should Not Work', price: 1, categoryId: categoryAId });
    expect(createResponse.status).toBe(403);
  });
});
