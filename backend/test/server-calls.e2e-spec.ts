import { INestApplication } from '@nestjs/common';
import { StaffRole } from '@prisma/client';
import request from 'supertest';
import { App } from 'supertest/types';
import { CUSTOMER_SESSION_COOKIE_NAME } from '../src/customer-session/customer-session.service';
import { createTestPrismaClient } from './utils/prisma-client';
import { createTestApp } from './utils/test-app';
import {
  FixtureUser,
  TenantFixture,
  seedAdditionalUser,
  seedTenant,
  teardownTenant,
} from './utils/tenant-fixtures';

function cookiePair(response: request.Response, name: string): string {
  const setCookie = (response.headers['set-cookie'] ?? []) as unknown as
    string[] | undefined;
  const header = (setCookie ?? []).find((entry) =>
    entry.startsWith(`${name}=`),
  );

  if (!header) {
    throw new Error(`Expected a Set-Cookie header for "${name}"`);
  }

  return header.split(';')[0];
}

interface ServerCallBody {
  id: string;
  tableNumber: string;
  status: string;
  acknowledgedByName: string | null;
}

/**
 * "Call the server", end to end: a diner buzzes from their QR session, it
 * lands on the floor, and exactly one server can claim it.
 *
 * The two collision rules are what this file mostly exists to pin down —
 * repeat presses collapse into one call, and a second server answering an
 * already-answered call is refused rather than silently overwriting who
 * took it.
 *
 * Requires a reachable Postgres with migrations applied.
 */
describe('Server calls (e2e)', () => {
  let app: INestApplication<App>;
  const prisma = createTestPrismaClient();
  let tenantA: TenantFixture;
  let tenantB: TenantFixture;
  let serverOne: FixtureUser;
  let serverTwo: FixtureUser;
  let kitchenA: FixtureUser;
  let ownerTokenA: string;
  let serverOneToken: string;
  let serverTwoToken: string;
  let kitchenToken: string;
  let ownerTokenB: string;
  let qrToken: string;

  async function login(email: string, password: string): Promise<string> {
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password });

    return (response.body as { data: { accessToken: string } }).data
      .accessToken;
  }

  async function scan(): Promise<string> {
    const response = await request(app.getHttpServer()).post(
      `/api/v1/qr/${qrToken}/scan`,
    );
    return cookiePair(response, CUSTOMER_SESSION_COOKIE_NAME);
  }

  function raise(sessionCookie: string) {
    return request(app.getHttpServer())
      .post('/api/v1/server-calls')
      .set('Cookie', sessionCookie);
  }

  beforeAll(async () => {
    app = await createTestApp();

    tenantA = await seedTenant(prisma, 'CallA', StaffRole.OWNER);
    tenantB = await seedTenant(prisma, 'CallB', StaffRole.OWNER);

    // Two of them in one restaurant — impossible for any other role, and
    // the precondition for every race test below.
    serverOne = await seedAdditionalUser(
      prisma,
      tenantA.restaurant.id,
      'CallA1',
      StaffRole.SERVER,
    );
    serverTwo = await seedAdditionalUser(
      prisma,
      tenantA.restaurant.id,
      'CallA2',
      StaffRole.SERVER,
    );
    kitchenA = await seedAdditionalUser(
      prisma,
      tenantA.restaurant.id,
      'CallAK',
      StaffRole.KITCHEN_STAFF,
    );

    ownerTokenA = await login(tenantA.user.email, tenantA.user.password);
    serverOneToken = await login(serverOne.email, serverOne.password);
    serverTwoToken = await login(serverTwo.email, serverTwo.password);
    kitchenToken = await login(kitchenA.email, kitchenA.password);
    ownerTokenB = await login(tenantB.user.email, tenantB.user.password);

    const table = await prisma.table.findUniqueOrThrow({
      where: { id: tenantA.table.id },
    });
    qrToken = table.qrToken;
  });

  afterEach(async () => {
    await prisma.serverCall.deleteMany({
      where: { restaurantId: tenantA.restaurant.id },
    });
  });

  afterAll(async () => {
    await teardownTenant(prisma, tenantA);
    await teardownTenant(prisma, tenantB);
    await prisma.$disconnect();
    await app.close();
  });

  it('lets one restaurant hold several server accounts', async () => {
    const response = await request(app.getHttpServer())
      .get(`/api/v1/restaurants/${tenantA.restaurant.id}/staff`)
      .set('Authorization', `Bearer ${ownerTokenA}`);

    const staff = (response.body as { data: { role: string }[] }).data;
    expect(staff.filter((member) => member.role === 'SERVER')).toHaveLength(2);
  });

  it('rejects a call with no customer session', async () => {
    const response = await request(app.getHttpServer()).post(
      '/api/v1/server-calls',
    );

    expect(response.status).toBe(401);
  });

  it('raises a call bound to the scanned table and shows it on the staff board', async () => {
    const sessionCookie = await scan();

    const raised = await raise(sessionCookie);
    expect(raised.status).toBe(200);
    const call = (raised.body as { data: ServerCallBody }).data;
    expect(call.status).toBe('OPEN');
    expect(call.tableNumber).toBe('1');
    // The session identifier is a secret and must not come back out.
    expect(call).not.toHaveProperty('customerSessionId');

    const board = await request(app.getHttpServer())
      .get(`/api/v1/restaurants/${tenantA.restaurant.id}/server-calls`)
      .set('Authorization', `Bearer ${serverOneToken}`);

    expect(board.status).toBe(200);
    const open = (board.body as { data: ServerCallBody[] }).data;
    expect(open.map((entry) => entry.id)).toEqual([call.id]);
  });

  it('collapses repeat presses at the same table into the one open call', async () => {
    const sessionCookie = await scan();

    const first = await raise(sessionCookie);
    const second = await raise(sessionCookie);

    expect(second.status).toBe(200);
    expect((second.body as { data: ServerCallBody }).data.id).toBe(
      (first.body as { data: ServerCallBody }).data.id,
    );

    const rows = await prisma.serverCall.count({
      where: { tableId: tenantA.table.id },
    });
    expect(rows).toBe(1);
  });

  it('collapses presses from two different phones at the same table', async () => {
    // Separate scans, so genuinely different customer sessions — the
    // dedupe has to key on the table, not on who pressed.
    const phoneOne = await scan();
    const phoneTwo = await scan();

    const first = await raise(phoneOne);
    const second = await raise(phoneTwo);

    expect((second.body as { data: ServerCallBody }).data.id).toBe(
      (first.body as { data: ServerCallBody }).data.id,
    );
  });

  it('lets exactly one server claim a call and tells the other who took it', async () => {
    const sessionCookie = await scan();
    const call = (await raise(sessionCookie)).body as { data: ServerCallBody };
    const callId = call.data.id;

    const first = await request(app.getHttpServer())
      .post(
        `/api/v1/restaurants/${tenantA.restaurant.id}/server-calls/${callId}/acknowledge`,
      )
      .set('Authorization', `Bearer ${serverOneToken}`);

    expect(first.status).toBe(200);
    const claimed = (first.body as { data: ServerCallBody }).data;
    expect(claimed.status).toBe('ACKNOWLEDGED');
    const serverOneRow = await prisma.user.findUniqueOrThrow({
      where: { id: serverOne.id },
    });
    expect(claimed.acknowledgedByName).toBe(serverOneRow.name);

    const second = await request(app.getHttpServer())
      .post(
        `/api/v1/restaurants/${tenantA.restaurant.id}/server-calls/${callId}/acknowledge`,
      )
      .set('Authorization', `Bearer ${serverTwoToken}`);

    expect(second.status).toBe(409);
    expect((second.body as { message: string }).message).toContain(
      'already taking care of table 1',
    );

    // The first server keeps the credit — the loser must not overwrite it.
    const stored = await prisma.serverCall.findUniqueOrThrow({
      where: { id: callId },
    });
    expect(stored.acknowledgedById).toBe(serverOne.id);
    // Slot released, so the table is free to call again.
    expect(stored.openTableId).toBeNull();
  });

  it('lets the table call again once the previous call was answered', async () => {
    const sessionCookie = await scan();
    const first = (await raise(sessionCookie)).body as { data: ServerCallBody };

    await request(app.getHttpServer())
      .post(
        `/api/v1/restaurants/${tenantA.restaurant.id}/server-calls/${first.data.id}/acknowledge`,
      )
      .set('Authorization', `Bearer ${serverOneToken}`);

    const second = await raise(sessionCookie);

    expect(second.status).toBe(200);
    expect((second.body as { data: ServerCallBody }).data.id).not.toBe(
      first.data.id,
    );
  });

  it('forbids Kitchen Staff from answering a call they cannot walk to', async () => {
    const sessionCookie = await scan();
    const call = (await raise(sessionCookie)).body as { data: ServerCallBody };

    const response = await request(app.getHttpServer())
      .post(
        `/api/v1/restaurants/${tenantA.restaurant.id}/server-calls/${call.data.id}/acknowledge`,
      )
      .set('Authorization', `Bearer ${kitchenToken}`);

    expect(response.status).toBe(403);
  });

  it("hides one restaurant's calls from another's staff", async () => {
    const sessionCookie = await scan();
    const call = (await raise(sessionCookie)).body as { data: ServerCallBody };

    const board = await request(app.getHttpServer())
      .get(`/api/v1/restaurants/${tenantA.restaurant.id}/server-calls`)
      .set('Authorization', `Bearer ${ownerTokenB}`);
    expect(board.status).toBe(404);

    const claim = await request(app.getHttpServer())
      .post(
        `/api/v1/restaurants/${tenantB.restaurant.id}/server-calls/${call.data.id}/acknowledge`,
      )
      .set('Authorization', `Bearer ${ownerTokenB}`);
    expect(claim.status).toBe(404);
  });
});
