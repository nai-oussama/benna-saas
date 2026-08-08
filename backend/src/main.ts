import { Logger, ValidationPipe, VersioningType } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { AppConfig } from './config/configuration';

async function bootstrap(): Promise<void> {
  const logger = new Logger('Bootstrap');

  const app = await NestFactory.create(AppModule, {
    // Buffer logs until our own logger takes over (avoids losing early
    // startup logs, which matters when debugging boot failures).
    bufferLogs: true,
  });

  const configService = app.get(ConfigService<AppConfig, true>);
  const port = configService.get('port', { infer: true });
  const apiPrefix = configService.get('apiPrefix', { infer: true });
  const corsOrigin = configService.get('cors.origin', { infer: true });
  const env = configService.get('env', { infer: true });

  // Security headers (CSP, X-Frame-Options, HSTS, etc.) — non-negotiable
  // for any production API.
  app.use(helmet());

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
