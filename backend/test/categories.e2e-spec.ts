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
 * HTTP-level cross-tenant + role coverage for Category CRUD, mirroring
 * tables.e2e-spec.ts's pattern.
 *
 * Requires a reachable Postgres with migrations applied.
 */
describe('Categories (e2e)', () => {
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

    tenantA = await seedTenant(prisma, 'CatA', StaffRole.MANAGER);
    tenantB = await seedTenant(prisma, 'CatB', StaffRole.MANAGER);
    kitchenA = await seedAdditionalUser(
      prisma,
      tenantA.restaurant.id,
      'CatA',
      StaffRole.KITCHEN_STAFF,
    );

    managerTokenA = await login(tenantA.user.email, tenantA.user.password);
    kitchenTokenA = await login(kitchenA.email, kitchenA.password);

    const categoryA = await prisma.category.create({
      data: { restaurantId: tenantA.restaurant.id, name: 'Drinks' },
    });
    categoryAId = categoryA.id;

    const categoryB = await prisma.category.create({
      data: { restaurantId: tenantB.restaurant.id, name: 'Drinks' },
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
      `/api/v1/restaurants/${tenantA.restaurant.id}/categories`,
    );

    expect(response.status).toBe(401);
  });

  it('lets a Manager create and append categories with a computed displayOrder', async () => {
    const response = await request(app.getHttpServer())
      .post(`/api/v1/restaurants/${tenantA.restaurant.id}/categories`)
      .set('Authorization', `Bearer ${managerTokenA}`)
      .send({ name: 'Desserts' });

    expect(response.status).toBe(201);
    const created = (
      response.body as { data: { name: string; displayOrder: number } }
    ).data;
    expect(created.name).toBe('Desserts');
    expect(created.displayOrder).toBeGreaterThanOrEqual(1);
  });

  it('rejects a duplicate category name within the same restaurant with 409', async () => {
    const response = await request(app.getHttpServer())
      .post(`/api/v1/restaurants/${tenantA.restaurant.id}/categories`)
      .set('Authorization', `Bearer ${managerTokenA}`)
      .send({ name: 'Drinks' });

    expect(response.status).toBe(409);
  });

  it("returns 404 when fetching another restaurant's category by a guessed ID", async () => {
    const response = await request(app.getHttpServer())
      .get(
        `/api/v1/restaurants/${tenantA.restaurant.id}/categories/${categoryBId}`,
      )
      .set('Authorization', `Bearer ${managerTokenA}`);

    expect(response.status).toBe(404);
  });

  it('forbids Kitchen Staff from creating a category but allows reading', async () => {
    const readResponse = await request(app.getHttpServer())
      .get(`/api/v1/restaurants/${tenantA.restaurant.id}/categories`)
      .set('Authorization', `Bearer ${kitchenTokenA}`);
    expect(readResponse.status).toBe(200);

    const createResponse = await request(app.getHttpServer())
      .post(`/api/v1/restaurants/${tenantA.restaurant.id}/categories`)
      .set('Authorization', `Bearer ${kitchenTokenA}`)
      .send({ name: 'Should Not Work' });
    expect(createResponse.status).toBe(403);
  });

  it('refuses to delete a category that still has active menu items (409), then allows it once empty', async () => {
    const menuItem = await prisma.menuItem.create({
      data: {
        restaurantId: tenantA.restaurant.id,
        categoryId: categoryAId,
        name: 'Blocking Item',
        price: '5.00',
      },
    });

    const blockedResponse = await request(app.getHttpServer())
      .delete(
        `/api/v1/restaurants/${tenantA.restaurant.id}/categories/${categoryAId}`,
      )
      .set('Authorization', `Bearer ${managerTokenA}`);
    expect(blockedResponse.status).toBe(409);

    await prisma.menuItem.update({
      where: { id: menuItem.id },
      data: { deletedAt: new Date() },
    });

    const allowedResponse = await request(app.getHttpServer())
      .delete(
        `/api/v1/restaurants/${tenantA.restaurant.id}/categories/${categoryAId}`,
      )
      .set('Authorization', `Bearer ${managerTokenA}`);
    expect(allowedResponse.status).toBe(204);
  });
});
