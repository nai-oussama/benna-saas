import {
  INestApplication,
  ValidationPipe,
  VersioningType,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test, TestingModule } from '@nestjs/testing';
import { ThrottlerStorage } from '@nestjs/throttler';
import cookieParser from 'cookie-parser';
import { App } from 'supertest/types';
import { AppModule } from '../../src/app.module';
import { SupabaseAdminService } from '../../src/auth/supabase/supabase-admin.service';
import { AppConfig } from '../../src/config/configuration';

export interface CreateTestAppOptions {
  /**
   * Set false to disable rate limiting for this app.
   *
   * Needed by suites whose *subject* requires more writes than a human
   * would ever make in an hour — registering eight businesses to prove
   * the trial rule, or submitting six receipts to prove the review
   * queue works. Those runs hit the deliberately tight per-route budgets
   * (5 registrations/hour, 5 receipts/hour) and start failing with 429s
   * that say nothing about the feature under test.
   *
   * Left on by default, so a suite has to ask. The budgets themselves
   * stay under test where they belong: auth-registration.e2e-spec.ts
   * asserts registration's, and the payments suite asserts the receipt
   * endpoint's in its own throttled app.
   */
  throttling?: boolean;
}

/**
 * Mirrors the request-handling parts of main.ts's bootstrap() (global
 * prefix, versioning, DTO validation, cookie parsing, static uploads) so
 * e2e tests exercise the same routing/validation behavior real clients
 * hit — without the process-level concerns (helmet, compression, actually
 * listening on a port) that don't matter for supertest.
 */
export async function createTestApp(
  options: CreateTestAppOptions = {},
): Promise<INestApplication<App>> {
  const builder = Test.createTestingModule({
    imports: [AppModule],
  });

  if (options.throttling === false) {
    // The storage, not the guard: ThrottlerGuard is registered as
    // `{ provide: APP_GUARD, useClass: ThrottlerGuard }`, which Nest
    // instantiates directly — overrideGuard(ThrottlerGuard) has no
    // provider token to replace and silently does nothing. Replacing
    // what the guard counts *with* works wherever it is registered, and
    // keeps the real guard (and its per-route @Throttle metadata) in the
    // chain.
    builder.overrideProvider(ThrottlerStorage).useValue({
      increment: () =>
        Promise.resolve({
          totalHits: 0,
          timeToExpire: 0,
          isBlocked: false,
          timeToBlockExpire: 0,
        }),
    });
  }

  const moduleFixture: TestingModule = await builder.compile();

  const app = moduleFixture.createNestApplication<NestExpressApplication>();

  // Mirrors main.ts. Suites that need requests to look like they come
  // from different clients (the per-account login throttle) set
  // TRUST_PROXY and send X-Forwarded-For; everything else leaves it off
  // and is unaffected.
  app.set(
    'trust proxy',
    app.get(ConfigService<AppConfig, true>).get('trustProxy', { infer: true }),
  );

  app.use(cookieParser());
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );
  app.setGlobalPrefix('api', { exclude: ['health'] });
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });

  await app.init();

  // No suite sends real mail. Registration now mails a confirmation
  // link for every signup, and e2e addresses are made up: through a
  // real SMTP relay each one would bounce, spend the hourly budget and
  // dent the sender's reputation. Suites that count a send re-spy the
  // same method (see reset-mail-spy.ts) and get this stub back.
  const supabase = app.get(SupabaseAdminService);
  jest.spyOn(supabase, 'resendConfirmationEmail').mockResolvedValue(true);
  jest.spyOn(supabase, 'sendPasswordResetEmail').mockResolvedValue(true);

  return app;
}
