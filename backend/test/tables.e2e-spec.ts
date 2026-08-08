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
 * HTTP-level cross-tenant + role coverage for Table CRUD, extending the
 * Phase 0 tenant-isolation baseline the same way restaurants.e2e-spec.ts
 * does for Restaurant CRUD.
 *
 * Requires a reachable Postgres with migrations applied.
 */
describe('Tables (e2e)', () => {
  let app: INestApplication<App>;
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
  });
  let tenantA: TenantFixture;
  let tenantB: TenantFixture;
  let kitchenA: FixtureUser;
  let managerTokenA: string;
  let kitchenTokenA: string;

  async function login(email: string, password: string): Promise<string> {
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password });

    return (response.body as { data: { accessToken: string } }).data
      .accessToken;
  }

  beforeAll(async () => {
    app = await createTestApp();

    tenantA = await seedTenant(prisma, 'A', StaffRole.MANAGER);
    tenantB = await seedTenant(prisma, 'B', StaffRole.MANAGER);
    kitchenA = await seedAdditionalUser(
      prisma,
      tenantA.restaurant.id,
      'A',
      StaffRole.KITCHEN_STAFF,
    );

    managerTokenA = await login(tenantA.user.email, tenantA.user.password);
    kitchenTokenA = await login(kitchenA.email, kitchenA.password);
  });

  afterAll(async () => {
    await teardownTenant(prisma, tenantA);
    await teardownTenant(prisma, tenantB);
    await prisma.$disconnect();
    await app.close();
  });

  it('rejects requests with no token', async () => {
    const response = await request(app.getHttpServer()).get(
      `/api/v1/restaurants/${tenantA.restaurant.id}/tables`,
    );

    expect(response.status).toBe(401);
  });

  it("lets a Manager list their own restaurant's tables", async () => {
    const response = await request(app.getHttpServer())
      .get(`/api/v1/restaurants/${tenantA.restaurant.id}/tables`)
      .set('Authorization', `Bearer ${managerTokenA}`);

    expect(response.status).toBe(200);
    const tableIds = (response.body as { data: { id: string }[] }).data.map(
      (table) => table.id,
    );
    expect(tableIds).toContain(tenantA.table.id);
    expect(tableIds).not.toContain(tenantB.table.id);
  });

  it('lets a Manager create a table with an auto-generated, non-sequential QR token', async () => {
    const response = await request(app.getHttpServer())
      .post(`/api/v1/restaurants/${tenantA.restaurant.id}/tables`)
      .set('Authorization', `Bearer ${managerTokenA}`)
      .send({ tableNumber: '2' });

    expect(response.status).toBe(201);
    const created = (
      response.body as {
        data: { tableNumber: string; qrToken: string; status: string };
      }
    ).data;
    expect(created.tableNumber).toBe('2');
    expect(created.status).toBe('FREE');
    expect(created.qrToken).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
  });

  it('rejects a duplicate table number within the same restaurant with 409', async () => {
    const response = await request(app.getHttpServer())
      .post(`/api/v1/restaurants/${tenantA.restaurant.id}/tables`)
      .set('Authorization', `Bearer ${managerTokenA}`)
      .send({ tableNumber: '1' }); // seedTenant already creates table "1"

    expect(response.status).toBe(409);
  });

  it("returns 404 (never 200 or 403) when fetching another restaurant's table by a guessed ID", async () => {
    const response = await request(app.getHttpServer())
      .get(
        `/api/v1/restaurants/${tenantA.restaurant.id}/tables/${tenantB.table.id}`,
      )
      .set('Authorization', `Bearer ${managerTokenA}`);

    expect(response.status).toBe(404);
  });

  it('returns 404 when the restaurantId in the URL belongs to a different tenant, even for a real table', async () => {
    const response = await request(app.getHttpServer())
      .get(
        `/api/v1/restaurants/${tenantB.restaurant.id}/tables/${tenantB.table.id}`,
      )
      .set('Authorization', `Bearer ${managerTokenA}`);

    expect(response.status).toBe(404);
  });

  it("returns 404 when updating another tenant's table by a guessed ID", async () => {
    const response = await request(app.getHttpServer())
      .patch(
        `/api/v1/restaurants/${tenantA.restaurant.id}/tables/${tenantB.table.id}`,
      )
      .set('Authorization', `Bearer ${managerTokenA}`)
      .send({ tableNumber: 'hijacked' });

    expect(response.status).toBe(404);
  });

  it("returns 404 when regenerating another tenant's QR token by a guessed ID", async () => {
    const before = await prisma.table.findUnique({
      where: { id: tenantB.table.id },
    });

    const response = await request(app.getHttpServer())
      .post(
        `/api/v1/restaurants/${tenantA.restaurant.id}/tables/${tenantB.table.id}/regenerate-qr`,
      )
      .set('Authorization', `Bearer ${managerTokenA}`);

    expect(response.status).toBe(404);

    const after = await prisma.table.findUnique({
      where: { id: tenantB.table.id },
    });
    expect(after?.qrToken).toBe(before?.qrToken);
  });

  it("lets a Manager regenerate their own table's QR token, invalidating the old one", async () => {
    const before = await prisma.table.findUniqueOrThrow({
      where: { id: tenantA.table.id },
    });

    const response = await request(app.getHttpServer())
      .post(
        `/api/v1/restaurants/${tenantA.restaurant.id}/tables/${tenantA.table.id}/regenerate-qr`,
      )
      .set('Authorization', `Bearer ${managerTokenA}`);

    expect(response.status).toBe(201);
    const updated = (response.body as { data: { qrToken: string } }).data;
    expect(updated.qrToken).not.toBe(before.qrToken);
  });

  it('lets Kitchen Staff read tables but forbids creating one', async () => {
    const readResponse = await request(app.getHttpServer())
      .get(`/api/v1/restaurants/${tenantA.restaurant.id}/tables`)
      .set('Authorization', `Bearer ${kitchenTokenA}`);
    expect(readResponse.status).toBe(200);

    const createResponse = await request(app.getHttpServer())
      .post(`/api/v1/restaurants/${tenantA.restaurant.id}/tables`)
      .set('Authorization', `Bearer ${kitchenTokenA}`)
      .send({ tableNumber: '99' });
    expect(createResponse.status).toBe(403);
  });

  it('forbids Kitchen Staff from regenerating a QR token', async () => {
    const response = await request(app.getHttpServer())
      .post(
        `/api/v1/restaurants/${tenantA.restaurant.id}/tables/${tenantA.table.id}/regenerate-qr`,
      )
      .set('Authorization', `Bearer ${kitchenTokenA}`);

    expect(response.status).toBe(403);
  });

  it('forbids Kitchen Staff from deleting a table', async () => {
    const response = await request(app.getHttpServer())
      .delete(
        `/api/v1/restaurants/${tenantA.restaurant.id}/tables/${tenantA.table.id}`,
      )
      .set('Authorization', `Bearer ${kitchenTokenA}`);

    expect(response.status).toBe(403);
  });

  it('lets a Manager delete their own table, after which it 404s', async () => {
    const created = await request(app.getHttpServer())
      .post(`/api/v1/restaurants/${tenantA.restaurant.id}/tables`)
      .set('Authorization', `Bearer ${managerTokenA}`)
      .send({ tableNumber: 'to-delete' });
    const tableId = (created.body as { data: { id: string } }).data.id;

    const deleteResponse = await request(app.getHttpServer())
      .delete(`/api/v1/restaurants/${tenantA.restaurant.id}/tables/${tableId}`)
      .set('Authorization', `Bearer ${managerTokenA}`);
    expect(deleteResponse.status).toBe(204);

    const getResponse = await request(app.getHttpServer())
      .get(`/api/v1/restaurants/${tenantA.restaurant.id}/tables/${tableId}`)
      .set('Authorization', `Bearer ${managerTokenA}`);
    expect(getResponse.status).toBe(404);
  });
});
