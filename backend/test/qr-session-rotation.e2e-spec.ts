import { INestApplication } from '@nestjs/common';
import { StaffRole } from '@prisma/client';
import request from 'supertest';
import { App } from 'supertest/types';
import { CUSTOMER_SESSION_COOKIE_NAME } from '../src/customer-session/customer-session.service';
import { createTestPrismaClient } from './utils/prisma-client';
import { createTestApp } from './utils/test-app';
import { data } from './utils/response';
import {
  seedTenant,
  teardownTenant,
  TENANT_FIXTURE_PASSWORD,
  TenantFixture,
} from './utils/tenant-fixtures';

/**
 * Regenerating a table's QR code is the only remedy staff have when one
 * has been photographed, copied or walked off with. It has to actually
 * end the sessions that code produced — otherwise it stops new scans
 * while whoever holds the old code keeps ordering to that table for the
 * rest of the session's four hours, which is exactly the window the
 * person pressing the button is trying to close.
 */
/** Local, mirroring orders.e2e-spec — there is no shared helper for this. */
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

describe('QR rotation ends existing customer sessions (e2e)', () => {
  let app: INestApplication<App>;
  const prisma = createTestPrismaClient();
  let tenant: TenantFixture;
  let staffToken: string;

  beforeAll(async () => {
    app = await createTestApp({ throttling: false });
    tenant = await seedTenant(prisma, `qrrot-${Date.now()}`, StaffRole.MANAGER);

    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: tenant.user.email, password: TENANT_FIXTURE_PASSWORD });
    staffToken = data<{ accessToken: string }>(login).accessToken;
  });

  afterAll(async () => {
    await teardownTenant(prisma, tenant);
    await app.close();
    await prisma.$disconnect();
  });

  async function currentQrToken(): Promise<string> {
    const table = await prisma.table.findUniqueOrThrow({
      where: { id: tenant.table.id },
      select: { qrToken: true },
    });
    return table.qrToken;
  }

  async function openSession(): Promise<string> {
    const scan = await request(app.getHttpServer()).post(
      `/api/v1/qr/${await currentQrToken()}/scan`,
    );
    expect(scan.status).toBe(201);
    return cookiePair(scan, CUSTOMER_SESSION_COOKIE_NAME);
  }

  function regenerate() {
    return request(app.getHttpServer())
      .post(
        `/api/v1/restaurants/${tenant.restaurant.id}/tables/${tenant.table.id}/regenerate-qr`,
      )
      .set('Authorization', `Bearer ${staffToken}`)
      .expect(201);
  }

  /** Puts one orderable item in this session's cart. */
  async function fillCart(cookie: string): Promise<void> {
    const category = await prisma.category.create({
      data: { restaurantId: tenant.restaurant.id, name: `Cat ${Date.now()}` },
    });
    const item = await prisma.menuItem.create({
      data: {
        restaurantId: tenant.restaurant.id,
        categoryId: category.id,
        name: `Item ${Date.now()}`,
        price: '9.50',
        available: true,
      },
    });

    await request(app.getHttpServer())
      .post('/api/v1/cart/items')
      .set('Cookie', cookie)
      .send({ menuItemId: item.id, quantity: 1 })
      .expect(201);
  }

  it('refuses an order from a session opened with the superseded code', async () => {
    const cookie = await openSession();
    await fillCart(cookie);

    await regenerate();

    const response = await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Cookie', cookie);

    expect(response.status).toBe(401);
    expect(JSON.stringify(response.body)).toMatch(/scan it again/i);
  });

  it('refuses a server call from a session opened with the superseded code', async () => {
    const cookie = await openSession();

    await regenerate();

    const response = await request(app.getHttpServer())
      .post('/api/v1/server-calls')
      .set('Cookie', cookie);

    expect(response.status).toBe(404);
  });

  it('still lets a session opened with the current code order normally', async () => {
    await regenerate();
    const cookie = await openSession();
    await fillCart(cookie);

    await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Cookie', cookie)
      .expect(201);
  });
});
