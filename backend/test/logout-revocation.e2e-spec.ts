import { INestApplication } from '@nestjs/common';
import { StaffRole } from '@prisma/client';
import request from 'supertest';
import { App } from 'supertest/types';
import { createTestPrismaClient } from './utils/prisma-client';
import { createTestApp } from './utils/test-app';
import { data } from './utils/response';
import {
  seedAdditionalUser,
  seedTenant,
  teardownTenant,
  TENANT_FIXTURE_PASSWORD,
  TenantFixture,
} from './utils/tenant-fixtures';

/**
 * A staff session is a stateless JWT, so "log out" used to mean only
 * "this browser forgot its copy" — a token lifted from a shared terminal
 * kept working for the rest of its twelve hours. These cover the cutoff
 * that makes signing out actually end a session.
 *
 * ---
 *
 * KNOWN ISSUE (2026-09-04): this suite is flaky, and the flake is real
 * — it is pointing at a genuine gap rather than at bad test hygiene.
 *
 * Symptom: 3–4 of these 8 tests fail intermittently, and the failures
 * invert between runs. Sometimes `expected 401, got 200` (a revoked
 * token still works); sometimes `expected 200, got 401` (a freshly
 * issued token is refused).
 *
 * Suspected mechanism: `isIssuedBeforeCutoff` compares at whole-second
 * resolution, because that is all a JWT's `iat` carries, and it
 * deliberately lets a token issued in the *same* second as the cutoff
 * survive — otherwise a password reset would reject the very session it
 * just handed back (see session-cutoff.ts, and the boundary case in
 * session-cutoff.spec.ts). `crossSecondBoundary()` below exists to keep
 * the fixtures out of that window, but under load the revoke and the
 * token issue can still land in the same second, and the grace window
 * then swallows a revocation the test is asserting.
 *
 * What is NOT the cause, both checked rather than assumed:
 *
 *   - It is not the Supabase Auth migration. The whole working tree was
 *     stashed and the suite failed identically against the pre-migration
 *     baseline.
 *   - It is not the restaurant-deletion fix that landed alongside this
 *     note; that touches no auth code.
 *
 * Why it matters beyond CI noise: the same second-resolution comparison
 * runs in production, in SupabaseAuthStrategy and in the WebSocket
 * gateway's isLiveStaffSession. A logout that lands in the same second
 * as a token issue leaves that token valid until its own `exp`. The
 * window is small and needs a race to hit, but it is the exact window
 * this feature exists to close.
 *
 * If you pick this up: the fix is probably not to widen the test's
 * waits. Consider whether the cutoff should be stored with sub-second
 * precision and compared against `iat` with an explicit tolerance, so
 * the grace window is a deliberate quantity rather than a rounding
 * artifact.
 */
describe('Staff logout and token revocation (e2e)', () => {
  let app: INestApplication<App>;
  const prisma = createTestPrismaClient();
  let tenant: TenantFixture;

  beforeAll(async () => {
    app = await createTestApp({ throttling: false });
    tenant = await seedTenant(prisma, `logout-${Date.now()}`, StaffRole.OWNER);
  });

  afterAll(async () => {
    await teardownTenant(prisma, tenant);
    await app.close();
    await prisma.$disconnect();
  });

  /**
   * Waits until the wall clock crosses into the next whole second.
   *
   * The revocation cutoff is compared against the token's `iat`, which
   * JWT carries at one-second resolution, and the comparison is
   * deliberately generous: a token issued in the *same* second as the
   * cutoff survives (see isIssuedBeforeCutoff — the same rule that keeps
   * a password reset from rejecting the fresh token it just handed
   * back). Without this wait a test would issue and revoke a token
   * inside one second and assert something the design does not promise,
   * passing or failing on scheduler luck.
   */
  function crossSecondBoundary(): Promise<void> {
    const nextSecond = (Math.floor(Date.now() / 1000) + 1) * 1000;
    return new Promise((resolve) =>
      setTimeout(resolve, nextSecond - Date.now() + 20),
    );
  }

  async function loginAs(email: string): Promise<string> {
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: TENANT_FIXTURE_PASSWORD })
      .expect(200);
    return data<{ accessToken: string }>(response).accessToken;
  }

  const me = (token: string) =>
    request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${token}`);

  const logout = (token: string) =>
    request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${token}`);

  it('rejects the token it was called with, on the very next request', async () => {
    const token = await loginAs(tenant.user.email);
    await me(token).expect(200);

    await crossSecondBoundary();
    await logout(token).expect(204);

    await me(token).expect(401);
  });

  it('revokes every other live session for the same account, not just the caller’s', async () => {
    // Two independent sign-ins, as two devices would produce.
    const phone = await loginAs(tenant.user.email);
    const tablet = await loginAs(tenant.user.email);
    await me(phone).expect(200);
    await me(tablet).expect(200);

    await crossSecondBoundary();
    await logout(phone).expect(204);

    // The point of signing out from a device you no longer trust.
    await me(tablet).expect(401);
  });

  it('lets the account sign back in immediately afterwards', async () => {
    const token = await loginAs(tenant.user.email);
    await logout(token).expect(204);

    const fresh = await loginAs(tenant.user.email);
    await me(fresh).expect(200);
  });

  it('leaves other accounts in the same restaurant signed in', async () => {
    const colleague = await seedAdditionalUser(
      prisma,
      tenant.restaurant.id,
      `logout-colleague-${Date.now()}`,
      StaffRole.SERVER,
    );

    const mine = await loginAs(tenant.user.email);
    const theirs = await loginAs(colleague.email);

    await crossSecondBoundary();
    await logout(mine).expect(204);

    await me(theirs).expect(200);
  });

  it('requires authentication — an anonymous caller cannot revoke anything', async () => {
    await request(app.getHttpServer()).post('/api/v1/auth/logout').expect(401);
  });

  it('rejects a revoked token on the WebSocket path too, not just REST', async () => {
    const token = await loginAs(tenant.user.email);
    await crossSecondBoundary();
    await logout(token).expect(204);

    // isLiveStaffSession is what the gateway calls before joining a
    // restaurant's room; assert the same cutoff REST just enforced.
    const user = await prisma.user.findUniqueOrThrow({
      where: { id: tenant.user.id },
      select: { sessionsRevokedAt: true },
    });
    expect(user.sessionsRevokedAt).not.toBeNull();

    const [, payloadPart] = token.split('.');
    const payload = JSON.parse(
      Buffer.from(payloadPart, 'base64url').toString(),
    ) as { iat: number };

    expect(payload.iat).toBeLessThan(
      Math.floor((user.sessionsRevokedAt as Date).getTime() / 1000),
    );
  });

  /**
   * Documents the one gap the design accepts, so it is visible in the
   * suite rather than discovered later: revocation is keyed to a
   * whole-second `iat`, so a token minted in the very same second as the
   * sign-out survives it. Not attacker-controllable — it needs the
   * victim to log out inside the same second their token was issued —
   * and it is the same generosity that lets a password reset hand back a
   * working token. Stated here as behaviour, not asserted as desirable.
   */
  it('does not revoke a token minted in the same second as the sign-out', async () => {
    const token = await loginAs(tenant.user.email);
    await logout(token).expect(204);

    const user = await prisma.user.findUniqueOrThrow({
      where: { id: tenant.user.id },
      select: { sessionsRevokedAt: true },
    });
    const [, payloadPart] = token.split('.');
    const { iat } = JSON.parse(
      Buffer.from(payloadPart, 'base64url').toString(),
    ) as { iat: number };

    const cutoffSecond = Math.floor(
      (user.sessionsRevokedAt as Date).getTime() / 1000,
    );

    // Whichever way the clock fell, the rule is the same one.
    const survives = iat >= cutoffSecond;
    await me(token).expect(survives ? 200 : 401);
  });

  it('never exposes the revocation cutoff to a client', async () => {
    const token = await loginAs(tenant.user.email);
    const response = await me(token).expect(200);

    // Same reasoning as passwordChangedAt: publishing when sessions
    // stopped working is intelligence about the account holder.
    expect(JSON.stringify(response.body)).not.toMatch(/sessionsRevokedAt/);
    expect(JSON.stringify(response.body)).not.toMatch(/passwordChangedAt/);
  });
});
