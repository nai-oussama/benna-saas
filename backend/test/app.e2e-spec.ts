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

    expect(response.status).toBe(200);

    // Terminus' own payload sits inside the standard success envelope —
    // /health is a controller response like any other, and
    // TransformInterceptor is registered globally. Infra probes are
    // unaffected: the Docker HEALTHCHECK tests the status code, not the
    // body (see Dockerfile).
    //
    // This assertion used to look for `status` at the top level and pass
    // over the envelope entirely, which meant it failed against a
    // perfectly healthy API. It was also written to assert shape rather
    // than status "whether or not a DB is available" — a hedge that no
    // longer applies now the suite requires a reachable Postgres to run
    // at all (see test/utils/load-env.ts), so the real answer can be
    // asserted instead.
    expect(response.body).toMatchObject({
      success: true,
      data: {
        status: 'ok',
        info: { database: { status: 'up' } },
        details: { database: { status: 'up' } },
      },
    });
    expect(typeof (response.body as { timestamp: unknown }).timestamp).toBe(
      'string',
    );
  });

  it('/health (GET) is reachable without a staff token and outside the API prefix', async () => {
    // Two things infra depends on, both easy to break from a distance:
    // @Public() keeps the global JwtAuthGuard off it, and
    // VERSION_NEUTRAL keeps it off /v1 despite the global default
    // version (see HealthController's comment).
    await request(app.getHttpServer()).get('/health').expect(200);
    await request(app.getHttpServer()).get('/v1/health').expect(404);
    await request(app.getHttpServer()).get('/api/v1/health').expect(404);
  });
});
