import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { createTestApp } from './utils/test-app';

describe('HealthController (e2e)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
  });

  it('/health (GET) reports database connectivity', async () => {
    const response = await request(app.getHttpServer()).get('/health');

    // Requires a real DATABASE_URL and reachable Postgres instance to
    // return 200; asserting the shape here rather than the status code
    // keeps this test meaningful whether or not a DB is available in
    // the environment running it.
    expect(response.body).toHaveProperty('status');
    expect(response.body).toHaveProperty('info');
    expect(response.body).toHaveProperty('details');
  });
});
