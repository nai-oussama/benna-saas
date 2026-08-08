import { INestApplication } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, StaffRole } from '@prisma/client';
import * as jwt from 'jsonwebtoken';
import request from 'supertest';
import { App } from 'supertest/types';
import { CUSTOMER_SESSION_COOKIE_NAME } from '../src/customer-session/customer-session.service';
import { createTestApp } from './utils/test-app';
import {
  TenantFixture,
  seedTenant,
  teardownTenant,
} from './utils/tenant-fixtures';

function extractCookie(response: request.Response, name: string): string {
  const setCookie = (response.headers['set-cookie'] ?? []) as unknown as
    string[] | undefined;
  const cookieHeader = (setCookie ?? []).find((entry) =>
    entry.startsWith(`${name}=`),
  );

  if (!cookieHeader) {
    throw new Error(`Expected a Set-Cookie header for "${name}"`);
  }

  return cookieHeader;
}

/**
 * The customer-facing half of "QR Flow": scanning a table's QR token
 * resolves Restaurant + Table and issues a signed, HttpOnly session
 * cookie — no staff auth involved. Requires a reachable Postgres with
 * migrations applied.
 */
describe('QR scan (e2e)', () => {
  let app: INestApplication<App>;
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
  });
  let tenant: TenantFixture;
  let managerToken: string;

  beforeAll(async () => {
    app = await createTestApp();
    tenant = await seedTenant(prisma, 'QR', StaffRole.MANAGER);

    const loginResponse = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: tenant.user.email, password: tenant.user.password });
    managerToken = (loginResponse.body as { data: { accessToken: string } })
      .data.accessToken;
  });

  afterAll(async () => {
    await teardownTenant(prisma, tenant);
    await prisma.$disconnect();
    await app.close();
  });

  it('requires no staff token at all', async () => {
    const table = await prisma.table.findUniqueOrThrow({
      where: { id: tenant.table.id },
    });

    const response = await request(app.getHttpServer()).post(
      `/api/v1/qr/${table.qrToken}/scan`,
    );

    expect(response.status).toBe(201);
  });

  it('resolves the Restaurant + Table and issues an HttpOnly session cookie', async () => {
    const table = await prisma.table.findUniqueOrThrow({
      where: { id: tenant.table.id },
    });

    const response = await request(app.getHttpServer()).post(
      `/api/v1/qr/${table.qrToken}/scan`,
    );

    expect(response.status).toBe(201);
    const body = (
      response.body as {
        data: {
          restaurant: { id: string; name: string };
          table: { id: string; tableNumber: string };
        };
      }
    ).data;
    expect(body.restaurant.id).toBe(tenant.restaurant.id);
    expect(body.restaurant.name).toBe(tenant.restaurant.name);
    expect(body.table.id).toBe(tenant.table.id);

    const cookieHeader = extractCookie(response, CUSTOMER_SESSION_COOKIE_NAME);
    expect(cookieHeader).toMatch(/HttpOnly/i);

    const cookieValue = cookieHeader.split(';')[0].split('=')[1];
    const payload = jwt.verify(
      cookieValue,
      process.env.CUSTOMER_SESSION_SECRET as string,
    ) as { sessionId: string; restaurantId: string; tableId: string };

    expect(payload.restaurantId).toBe(tenant.restaurant.id);
    expect(payload.tableId).toBe(tenant.table.id);
    expect(typeof payload.sessionId).toBe('string');
    expect(payload.sessionId.length).toBeGreaterThan(0);
  });

  it('issues a distinct session (different sessionId) on every scan', async () => {
    const table = await prisma.table.findUniqueOrThrow({
      where: { id: tenant.table.id },
    });

    const responseA = await request(app.getHttpServer()).post(
      `/api/v1/qr/${table.qrToken}/scan`,
    );
    const responseB = await request(app.getHttpServer()).post(
      `/api/v1/qr/${table.qrToken}/scan`,
    );

    const secret = process.env.CUSTOMER_SESSION_SECRET as string;
    const decode = (response: request.Response): { sessionId: string } =>
      jwt.verify(
        extractCookie(response, CUSTOMER_SESSION_COOKIE_NAME)
          .split(';')[0]
          .split('=')[1],
        secret,
      ) as { sessionId: string };

    expect(decode(responseA).sessionId).not.toBe(decode(responseB).sessionId);
  });

  it('rejects a well-formed but nonexistent QR token with a friendly 404', async () => {
    const response = await request(app.getHttpServer()).post(
      '/api/v1/qr/00000000-0000-4000-8000-000000000000/scan',
    );

    expect(response.status).toBe(404);
    expect((response.body as { message: string }).message).toMatch(
      /ask staff/i,
    );
  });

  it('rejects a malformed token with 400, not 404', async () => {
    const response = await request(app.getHttpServer()).post(
      '/api/v1/qr/not-a-uuid/scan',
    );

    expect(response.status).toBe(400);
  });

  it('invalidates the old QR token immediately once staff regenerate it, while the new one works', async () => {
    const before = await prisma.table.findUniqueOrThrow({
      where: { id: tenant.table.id },
    });

    const regenerateResponse = await request(app.getHttpServer())
      .post(
        `/api/v1/restaurants/${tenant.restaurant.id}/tables/${tenant.table.id}/regenerate-qr`,
      )
      .set('Authorization', `Bearer ${managerToken}`);
    expect(regenerateResponse.status).toBe(201);
    const after = (regenerateResponse.body as { data: { qrToken: string } })
      .data;
    expect(after.qrToken).not.toBe(before.qrToken);

    const oldTokenScan = await request(app.getHttpServer()).post(
      `/api/v1/qr/${before.qrToken}/scan`,
    );
    expect(oldTokenScan.status).toBe(404);

    const newTokenScan = await request(app.getHttpServer()).post(
      `/api/v1/qr/${after.qrToken}/scan`,
    );
    expect(newTokenScan.status).toBe(201);
  });
});
