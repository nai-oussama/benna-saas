import { Logger, ValidationPipe, VersioningType } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { AppConfig } from './config/configuration';

async function bootstrap(): Promise<void> {
  const logger = new Logger('Bootstrap');

  // Typed as the Express app so uploaded images can be served as static
  // assets (see useStaticAssets below).
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    // Buffer logs until our own logger takes over (avoids losing early
    // startup logs, which matters when debugging boot failures).
    bufferLogs: true,
  });

  const configService = app.get(ConfigService<AppConfig, true>);
  const port = configService.get('port', { infer: true });
  const apiPrefix = configService.get('apiPrefix', { infer: true });
  const corsOrigin = configService.get('cors.origin', { infer: true });
  const env = configService.get('env', { infer: true });
  const uploadDirectory = configService.get('uploads.directory', {
    infer: true,
  });

  // What to believe about X-Forwarded-For. Off unless TRUST_PROXY says
  // otherwise, and it must say otherwise in any deployment with a load
  // balancer or TLS terminator in front — see configuration.ts.
  //
  // This one line decides whether every rate limit in the app works.
  // ThrottlerGuard counts per `req.ip`, and with no proxy configured
  // Express reports the socket peer — which behind a balancer is the
  // balancer, identically for every caller on the internet. The
  // carefully-sized per-route budgets (5 logins/min, 3 password resets
  // /hour, 20 QR scans/min) then stop being per-caller at all and become
  // one shared bucket: a single abuser exhausts the allowance for every
  // real customer at once, and no attacker is distinguishable from any
  // other. It also fixes `request.protocol`, which UploadsController
  // reads to build image URLs and which reports "http" behind a TLS
  // terminator without it.
  app.set('trust proxy', configService.get('trustProxy', { infer: true }));

  // Security headers (CSP, X-Frame-Options, HSTS, etc.) — non-negotiable
  // for any production API.
  //
  // crossOriginResourcePolicy is relaxed to cross-origin because the
  // frontend is served from a different port/host than this API, and
  // helmet's same-origin default makes the browser refuse to render
  // <img src> pointing at /uploads. It only affects who may *embed* our
  // static images; every JSON route is still governed by CORS above.
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );

  // Response compression — meaningful bandwidth savings on JSON payloads
  // at near-zero cost.
  app.use(compression());

  // No signing secret here: the customer session cookie's *value* is
  // already a self-verifying JWT (see CustomerSessionService), so
  // cookie-parser only needs to split the Cookie header into req.cookies
  // — an extra HMAC layer on top would be redundant.
  app.use(cookieParser());

  // CORS: origin is environment-driven, never hardcoded, per the
  // "no hardcoded values" project requirement. Tighten CORS_ORIGIN to
  // the actual frontend domain(s) in staging/production env files.
  app.enableCors({
    origin: corsOrigin,
    credentials: true, // required for the signed customer session cookie
  });

  // Global DTO validation — strips unknown properties and rejects
  // requests that don't match the DTO shape, before any handler runs.
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );

  // API is versioned from the start (/api/v1/...) so breaking changes
  // later don't require a big-bang migration for existing clients.
  app.setGlobalPrefix(apiPrefix, {
    exclude: ['health'], // infrastructure probes hit /health, unversioned
  });
  app.enableVersioning({
    type: VersioningType.URI,
    defaultVersion: '1',
  });

  // Uploaded images, served straight from disk at /uploads/<file>.
  // Deliberately outside the versioned API prefix: these are static
  // assets whose URLs are stored in the database (Restaurant.logoUrl,
  // MenuItem.imageUrl), and a stored URL must not break the day the API
  // moves to /v2. Filenames are server-generated UUIDs, so nothing here
  // is guessable or traversable.
  app.useStaticAssets(uploadDirectory, {
    prefix: '/uploads',
    index: false,
    // A year: the filename changes whenever the file does, so a cached
    // copy can never be stale.
    maxAge: '1y',
    immutable: true,
  });

  // Graceful shutdown: let Nest run onModuleDestroy hooks (closes the
  // Prisma connection cleanly) on SIGTERM/SIGINT, which matters for
  // container orchestrators doing rolling deploys.
  app.enableShutdownHooks();

  await app.listen(port);

  logger.log(`Application is running on: http://localhost:${port}`);
  logger.log(`Environment: ${env}`);
  logger.log(`API prefix: /${apiPrefix}/v1`);
  logger.log(`Health check: http://localhost:${port}/health`);
}

void bootstrap();
