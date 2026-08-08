import { INestApplication } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, StaffRole } from '@prisma/client';
import request from 'supertest';
import { App } from 'supertest/types';
import {
  TenantFixture,
  seedTenant,
  teardownTenant,
} from './utils/tenant-fixtures';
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
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
  });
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
});
