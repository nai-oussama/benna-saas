import { createTestPrismaClient } from './utils/prisma-client';
import { rm } from 'node:fs/promises';
import { INestApplication } from '@nestjs/common';
import { StaffRole } from '@prisma/client';
import request from 'supertest';
import { App } from 'supertest/types';
import {
  FixtureUser,
  TenantFixture,
  seedAdditionalUser,
  seedTenant,
  teardownTenant,
} from './utils/tenant-fixtures';
import { createTestApp } from './utils/test-app';

// A real 1x1 PNG, so the signature check has something genuine to accept.
const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

interface UploadBody {
  url: string;
  fileName: string;
  bytes: number;
}

/**
 * Image uploads for logos, cover photos and menu-item pictures, and the
 * thing that makes them useful: the URL that comes back has to be one the
 * restaurant/menu DTOs will actually accept when it's saved.
 *
 * Requires a reachable Postgres with migrations applied.
 */
describe('Uploads (e2e)', () => {
  let app: INestApplication<App>;
  const prisma = createTestPrismaClient();

  let tenant: TenantFixture;
  let kitchenStaff: FixtureUser;
  let ownerToken: string;
  let kitchenToken: string;
  const uploadedFiles: string[] = [];

  async function login(email: string, password: string): Promise<string> {
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password });

    return (response.body as { data: { accessToken: string } }).data
      .accessToken;
  }

  beforeAll(async () => {
    app = await createTestApp();
    tenant = await seedTenant(prisma, 'Uploads', StaffRole.OWNER);
    kitchenStaff = await seedAdditionalUser(
      prisma,
      tenant.restaurant.id,
      'Uploads',
      StaffRole.KITCHEN_STAFF,
    );

    ownerToken = await login(tenant.user.email, tenant.user.password);
    kitchenToken = await login(kitchenStaff.email, kitchenStaff.password);
  });

  afterAll(async () => {
    for (const fileName of uploadedFiles) {
      await rm(`./uploads/${fileName}`, { force: true });
    }
    await teardownTenant(prisma, tenant);
    await prisma.$disconnect();
    await app.close();
  });

  it('accepts a PNG and returns a URL for it', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/uploads/image')
      .set('Authorization', `Bearer ${ownerToken}`)
      .attach('file', PNG_1X1, 'logo.png');

    expect(response.status).toBe(201);
    const body = (response.body as { data: UploadBody }).data;
    uploadedFiles.push(body.fileName);

    expect(body.fileName).toMatch(/^[0-9a-f-]{36}\.png$/);
    expect(body.url).toContain(`/uploads/${body.fileName}`);
    expect(body.bytes).toBe(PNG_1X1.length);
  });

  it('returns a URL the restaurant DTO accepts — including on localhost', async () => {
    const upload = await request(app.getHttpServer())
      .post('/api/v1/uploads/image')
      .set('Authorization', `Bearer ${ownerToken}`)
      // Supertest talks to an ephemeral port on 127.0.0.1, so this
      // exercises the no-TLD host case that a plain @IsUrl() rejects.
      .attach('file', PNG_1X1, 'logo.png');
    const { url, fileName } = (upload.body as { data: UploadBody }).data;
    uploadedFiles.push(fileName);

    const saved = await request(app.getHttpServer())
      .patch(`/api/v1/restaurants/${tenant.restaurant.id}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ logoUrl: url, coverImageUrl: url });

    // The whole point: upload then save has to work in one go. A 400 here
    // means the URL we generate isn't one we accept back.
    expect(saved.status).toBe(200);
    expect((saved.body as { data: { logoUrl: string } }).data.logoUrl).toBe(
      url,
    );
  });

  it('serves the uploaded file back, embeddable cross-origin', async () => {
    const upload = await request(app.getHttpServer())
      .post('/api/v1/uploads/image')
      .set('Authorization', `Bearer ${ownerToken}`)
      .attach('file', PNG_1X1, 'photo.png');
    const { fileName } = (upload.body as { data: UploadBody }).data;
    uploadedFiles.push(fileName);

    const served = await request(app.getHttpServer()).get(
      `/uploads/${fileName}`,
    );

    expect(served.status).toBe(200);
    expect(served.headers['content-type']).toContain('image/png');
    expect(Buffer.from(served.body as Buffer).equals(PNG_1X1)).toBe(true);
  });

  it('rejects a file that is not really an image', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/uploads/image')
      .set('Authorization', `Bearer ${ownerToken}`)
      // The case a Content-Type check alone would wave through.
      .attach('file', Buffer.from('<script>alert(1)</script>'), {
        filename: 'evil.png',
        contentType: 'image/png',
      });

    expect(response.status).toBe(400);
  });

  it('rejects a request with no file at all', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/uploads/image')
      .set('Authorization', `Bearer ${ownerToken}`);

    expect(response.status).toBe(400);
  });

  it('is closed to Kitchen Staff and to anonymous callers', async () => {
    const asKitchen = await request(app.getHttpServer())
      .post('/api/v1/uploads/image')
      .set('Authorization', `Bearer ${kitchenToken}`)
      .attach('file', PNG_1X1, 'logo.png');
    expect(asKitchen.status).toBe(403);

    const anonymous = await request(app.getHttpServer())
      .post('/api/v1/uploads/image')
      .attach('file', PNG_1X1, 'logo.png');
    expect(anonymous.status).toBe(401);
  });
});
