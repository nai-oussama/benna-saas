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
import { AppConfig } from '../../src/config/configuration';
import { MailService } from '../../src/mail/mail.service';
import { TestMailbox } from './mailbox';

export interface CreateTestAppOptions {
  /**
   * Pass one to inspect what the app tried to send. Omit it and a
   * throwaway is used instead — MailService is *always* replaced, so no
   * suite depends on a Resend key or litters the output with
   * "[no RESEND_API_KEY]" warnings just for registering a user.
   */
  mailbox?: TestMailbox;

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
 *
 * Email is the one thing deliberately *not* real: see TestMailbox.
 */
export async function createTestApp(
  options: CreateTestAppOptions = {},
): Promise<INestApplication<App>> {
  const builder = Test.createTestingModule({
    imports: [AppModule],
  })
    .overrideProvider(MailService)
    .useValue(options.mailbox ?? new TestMailbox());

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

  // Uploaded images are served outside the API prefix, exactly as in
  // main.ts — a URL returned by POST /uploads/image has to actually
  // resolve, and that can only be asserted if the mount exists here too.
  const configService = app.get(ConfigService<AppConfig, true>);
  app.useStaticAssets(configService.get('uploads.directory', { infer: true }), {
    prefix: '/uploads',
    index: false,
  });

  await app.init();
  return app;
}
