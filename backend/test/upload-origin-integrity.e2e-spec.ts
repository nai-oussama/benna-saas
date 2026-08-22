import { INestApplication } from '@nestjs/common';
import { StaffRole } from '@prisma/client';
import request from 'supertest';
import { App } from 'supertest/types';
import { createTestPrismaClient } from './utils/prisma-client';
import { createTestApp } from './utils/test-app';
import { data } from './utils/response';
import {
  seedTenant,
  teardownTenant,
  TENANT_FIXTURE_PASSWORD,
  TenantFixture,
} from './utils/tenant-fixtures';

/** Smallest valid PNG — enough to pass the byte-signature check. */
const PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489' +
    '0000000a49444154789c6300010000050001' +
    '0d0a2db40000000049454e44ae426082',
  'hex',
);

/**
 * The URL an upload returns is not just a response — the dashboard
 * stores it in MenuItem.imageUrl / Restaurant.logoUrl, and from there it
 * is served to every customer who opens the menu. Deriving it from the
 * request's `Host` header therefore lets whoever makes the upload decide
 * where a restaurant's own images load from, permanently.
 */
describe('Upload URL origin integrity (e2e)', () => {
  const CONFIGURED_ORIGIN = 'https://cdn.real-restaurant.test';
  let app: INestApplication<App>;
  const prisma = createTestPrismaClient();
  let tenant: TenantFixture;
  let token: string;
  let previousBaseUrl: string | undefined;

  beforeAll(async () => {
    previousBaseUrl = process.env.PUBLIC_BASE_URL;
    // What a deployed install must set — env.validation now requires it
    // outside development for exactly this reason.
    process.env.PUBLIC_BASE_URL = CONFIGURED_ORIGIN;

    app = await createTestApp({ throttling: false });
    tenant = await seedTenant(prisma, `origin-${Date.now()}`, StaffRole.OWNER);

    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: tenant.user.email, password: TENANT_FIXTURE_PASSWORD })
      .expect(200);
    token = data<{ accessToken: string }>(login).accessToken;
  });

  afterAll(async () => {
    await teardownTenant(prisma, tenant);
    await app.close();
    await prisma.$disconnect();

    if (previousBaseUrl === undefined) {
      delete process.env.PUBLIC_BASE_URL;
    } else {
      process.env.PUBLIC_BASE_URL = previousBaseUrl;
    }
  });

  function upload(host?: string) {
    const pending = request(app.getHttpServer())
      .post('/api/v1/uploads/image')
      .set('Authorization', `Bearer ${token}`);

    if (host) {
      pending.set('Host', host);
    }

    return pending.attach('file', PNG, 'photo.png');
  }

  it('does not let a spoofed Host decide where the image is served from', async () => {
    const response = await upload('evil.example').expect(201);
    const { url } = data<{ url: string }>(response);

    expect(url).not.toContain('evil.example');
    expect(url.startsWith(`${CONFIGURED_ORIGIN}/uploads/`)).toBe(true);
  });

  it('returns the configured origin for an ordinary upload too', async () => {
    const response = await upload().expect(201);
    const { url } = data<{ url: string }>(response);

    expect(url.startsWith(`${CONFIGURED_ORIGIN}/uploads/`)).toBe(true);
  });

  it('still refuses a file whose bytes are not really an image', async () => {
    // Guards the fix against having loosened anything else on this path.
    await request(app.getHttpServer())
      .post('/api/v1/uploads/image')
      .set('Authorization', `Bearer ${token}`)
      .attach('file', Buffer.from('<script>alert(1)</script>'), 'x.png')
      .expect(400);
  });
});
