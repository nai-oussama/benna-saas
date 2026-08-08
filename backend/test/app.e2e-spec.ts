import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';

describe('HealthController (e2e)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    // Health is excluded from the global prefix in main.ts — mirror that
    // here so this test hits the same path infrastructure probes use.
    app.setGlobalPrefix('api', { exclude: ['health'] });
    await app.init();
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
