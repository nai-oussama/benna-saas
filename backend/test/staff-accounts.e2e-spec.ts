import { INestApplication } from '@nestjs/common';
import { StaffRole } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types';
import { hashPassword } from '../src/common/utils/password.util';
import { roleSlotFor } from '../src/users/staff-roles';
import {
  FixtureUser,
  TENANT_FIXTURE_PASSWORD,
  TenantFixture,
  seedAdditionalUser,
  seedTenant,
  teardownTenant,
  uniqueTestPhone,
} from './utils/tenant-fixtures';
import { createTestPrismaClient } from './utils/prisma-client';
import { createTestApp } from './utils/test-app';

interface SafeUserBody {
  id: string;
  restaurantId: string | null;
  email: string;
  name: string;
  role: StaffRole;
}

/**
 * Self-service registration (POST /auth/register) and employee
 * management (/restaurants/:restaurantId/staff) — the two ways a staff
 * account can come into existence.
 *
 * Requires a reachable Postgres with migrations applied.
 */
describe('Staff accounts (e2e)', () => {
  let app: INestApplication<App>;
  const prisma = createTestPrismaClient();

  let tenantA: TenantFixture;
  let tenantB: TenantFixture;
  let managerA: FixtureUser;
  let kitchenA: FixtureUser;
  let admin: FixtureUser;

  let ownerTokenA: string;
  let managerTokenA: string;
  let kitchenTokenA: string;
  let adminToken: string;
  let ownerTokenB: string;

  // POST /auth/login carries its own tight throttle (5/min per IP, see
  // AuthController), so this suite logs in exactly five times — all in
  // beforeAll — and reuses the tokens. Adding a sixth login anywhere
  // makes the suite 429 instead of testing what it means to test.
  const registeredEmails: string[] = [];

  function uniqueEmail(label: string): string {
    return `${label}-${randomUUID().slice(0, 8)}@example.test`.toLowerCase();
  }

  async function login(email: string, password: string): Promise<string> {
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password });

    return (response.body as { data: { accessToken: string } }).data
      .accessToken;
  }

  function staffUrl(restaurantId: string, suffix = ''): string {
    return `/api/v1/restaurants/${restaurantId}/staff${suffix}`;
  }

  beforeAll(async () => {
    app = await createTestApp();

    tenantA = await seedTenant(prisma, 'StaffA', StaffRole.OWNER);
    tenantB = await seedTenant(prisma, 'StaffB', StaffRole.OWNER);
    managerA = await seedAdditionalUser(
      prisma,
      tenantA.restaurant.id,
      'StaffA',
      StaffRole.MANAGER,
    );
    kitchenA = await seedAdditionalUser(
      prisma,
      tenantA.restaurant.id,
      'StaffA',
      StaffRole.KITCHEN_STAFF,
    );
    // SYSTEM_ADMIN is the one role with no restaurant of its own, so it
    // can't come from a tenant fixture.
    const adminEmail = uniqueEmail('staff-admin');
    const adminRow = await prisma.user.create({
      data: {
        restaurantId: null,
        email: adminEmail,
        passwordHash: await hashPassword(TENANT_FIXTURE_PASSWORD),
        name: 'Staff Admin',
        role: StaffRole.SYSTEM_ADMIN,
        roleSlot: roleSlotFor(StaffRole.SYSTEM_ADMIN),
        // Verified, for the same reason seedUser defaults to it: an
        // unverified account cannot log in or reach any protected route
        // (see EmailVerifiedGuard), so an unverified admin fixture would
        // fail at beforeAll rather than test anything.
        emailVerifiedAt: new Date(),
      },
    });
    admin = {
      id: adminRow.id,
      email: adminRow.email,
      password: TENANT_FIXTURE_PASSWORD,
      role: adminRow.role,
    };

    ownerTokenA = await login(tenantA.user.email, tenantA.user.password);
    managerTokenA = await login(managerA.email, managerA.password);
    kitchenTokenA = await login(kitchenA.email, kitchenA.password);
    adminToken = await login(admin.email, admin.password);
    ownerTokenB = await login(tenantB.user.email, tenantB.user.password);
  });

  afterAll(async () => {
    await teardownTenant(prisma, tenantA);
    await teardownTenant(prisma, tenantB);
    await prisma.user.deleteMany({ where: { id: admin.id } });
    await prisma.restaurant.deleteMany({
      where: { users: { some: { email: { in: registeredEmails } } } },
    });
    await prisma.$disconnect();
    await app.close();
  });

  describe('POST /auth/register', () => {
    it('creates a restaurant plus an unverified Owner, and issues no token', async () => {
      const email = uniqueEmail('new-owner');
      registeredEmails.push(email);

      const response = await request(app.getHttpServer())
        .post('/api/v1/auth/register')
        .send({
          restaurantName: 'Freshly Registered',
          restaurantPhone: uniqueTestPhone(),
          currency: 'EUR',
          name: 'New Owner',
          email,
          password: 'a-long-enough-password',
        });

      // 202, not 201: the caller is told to go read their email, not
      // that a resource was created (see AuthController.register).
      expect(response.status).toBe(202);
      expect(response.body).not.toHaveProperty('data.accessToken');
      expect(response.body).not.toHaveProperty('data.user');

      const owner = await prisma.user.findUniqueOrThrow({ where: { email } });
      expect(owner.role).toBe(StaffRole.OWNER);
      expect(owner.restaurantId).toEqual(expect.any(String));
      // Locked out until the emailed link is clicked — the whole point.
      expect(owner.emailVerifiedAt).toBeNull();
    });

    it('does not reveal that an email is already registered', async () => {
      const response = await request(app.getHttpServer())
        .post('/api/v1/auth/register')
        .send({
          restaurantName: 'Duplicate Attempt',
          restaurantPhone: uniqueTestPhone(),
          name: 'Someone Else',
          email: tenantA.user.email,
          password: 'a-long-enough-password',
        });

      // Same 202 a brand-new address gets. A 409 here would turn the
      // one endpoint a stranger can reach into a user-enumeration
      // oracle — see the dedicated registration suite.
      expect(response.status).toBe(202);
      expect(response.status).not.toBe(409);
    });

    it('rejects a password shorter than the minimum', async () => {
      const response = await request(app.getHttpServer())
        .post('/api/v1/auth/register')
        .send({
          restaurantName: 'Too Weak',
          restaurantPhone: uniqueTestPhone(),
          name: 'Weak Password',
          email: uniqueEmail('weak'),
          password: 'short',
        });

      expect(response.status).toBe(400);
    });
  });

  /**
   * These run in declaration order and share tenantA's three seeded
   * accounts, which matters here: a role can only be filled once per
   * restaurant, so the tests that need an empty Manager/Kitchen Staff
   * slot come after the one that frees it.
   */
  describe('staff management', () => {
    it('lets an Owner create a Manager for their own restaurant', async () => {
      const email = uniqueEmail('created-manager');

      // tenantB, not tenantA: tenantA's Manager slot is taken by the
      // seeded managerA, and a restaurant only gets one.
      const response = await request(app.getHttpServer())
        .post(staffUrl(tenantB.restaurant.id))
        .set('Authorization', `Bearer ${ownerTokenB}`)
        .send({
          email,
          password: 'a-long-enough-password',
          name: 'Created Manager',
          role: StaffRole.MANAGER,
        });

      expect(response.status).toBe(201);
      const created = (response.body as { data: SafeUserBody }).data;
      expect(created.role).toBe(StaffRole.MANAGER);
      expect(created.restaurantId).toBe(tenantB.restaurant.id);
      expect(created).not.toHaveProperty('passwordHash');
      expect(created.email).toBe(email);

      // The password was stored hashed, not verbatim — the account is a
      // real, loggable-in one (login itself is throttle-budgeted, so this
      // asserts on the row rather than spending a request).
      const row = await prisma.user.findUnique({ where: { id: created.id } });
      expect(row?.passwordHash).not.toBe('a-long-enough-password');
      expect(row?.passwordHash).toMatch(/^\$2[aby]\$/);

      // Verified on creation, unlike a self-service Owner. An
      // authenticated Owner vouching for the account is what the
      // verification gate exists to substitute for, and these are
      // exactly the logins most likely to point at a shared or
      // placeholder mailbox — leaving them unverified would strand them
      // with no way in (see UsersService.createStaffUser).
      expect(row?.emailVerifiedAt).toBeInstanceOf(Date);
    });

    it('lets a freshly created staff account sign straight in', async () => {
      const email = uniqueEmail('immediately-usable');

      await request(app.getHttpServer())
        .post(staffUrl(tenantB.restaurant.id))
        .set('Authorization', `Bearer ${ownerTokenB}`)
        .send({
          email,
          password: 'a-long-enough-password',
          name: 'Immediately Usable',
          // SERVER because it's the one uncapped role: these tests share
          // tenantB and run in declaration order, so taking a
          // single-seat slot here would fail a later test that needs it
          // (see the note above this describe).
          role: StaffRole.SERVER,
        })
        .expect(201);

      // The end-to-end consequence of the assertion above: no email is
      // ever sent to these accounts and the Owner hands over the
      // password by hand, so if the verification gate applied here the
      // account would be dead on arrival.
      //
      // On its own app instance because this suite's five logins are
      // budgeted against a 5/min throttle counted per instance (see the
      // note in beforeAll) — a sixth would 429 rather than answer.
      const loginApp = await createTestApp();
      try {
        await request(loginApp.getHttpServer())
          .post('/api/v1/auth/login')
          .send({ email, password: 'a-long-enough-password' })
          .expect(200);
      } finally {
        await loginApp.close();
      }
    });

    it('stops a Manager from creating another Manager', async () => {
      const escalation = await request(app.getHttpServer())
        .post(staffUrl(tenantA.restaurant.id))
        .set('Authorization', `Bearer ${managerTokenA}`)
        .send({
          email: uniqueEmail('escalated'),
          password: 'a-long-enough-password',
          name: 'Escalation Attempt',
          role: StaffRole.MANAGER,
        });
      expect(escalation.status).toBe(403);
    });

    it('refuses a second account for a role the restaurant already has', async () => {
      // tenantA already holds a Manager (managerA) and Kitchen Staff
      // (kitchenA) — each role is a single, shared login.
      for (const role of [StaffRole.MANAGER, StaffRole.KITCHEN_STAFF]) {
        const response = await request(app.getHttpServer())
          .post(staffUrl(tenantA.restaurant.id))
          .set('Authorization', `Bearer ${ownerTokenA}`)
          .send({
            email: uniqueEmail('second-of-role'),
            password: 'a-long-enough-password',
            name: 'Second Of Role',
            role,
          });

        expect(response.status).toBe(409);
        expect((response.body as { message: string }).message).toMatch(
          /already has a/,
        );
      }

      // The rejected creates left no rows behind.
      const list = await request(app.getHttpServer())
        .get(staffUrl(tenantA.restaurant.id))
        .set('Authorization', `Bearer ${ownerTokenA}`);
      const roles = (list.body as { data: SafeUserBody[] }).data.map(
        (u) => u.role,
      );
      expect(roles).toHaveLength(new Set(roles).size);
    });

    it('refuses to mint an Owner or System Admin through employee management', async () => {
      for (const role of [StaffRole.OWNER, StaffRole.SYSTEM_ADMIN]) {
        const response = await request(app.getHttpServer())
          .post(staffUrl(tenantA.restaurant.id))
          .set('Authorization', `Bearer ${ownerTokenA}`)
          .send({
            email: uniqueEmail('forbidden-role'),
            password: 'a-long-enough-password',
            name: 'Forbidden Role',
            role,
          });

        // Blocked by the DTO's allow-list before it ever reaches the service.
        expect(response.status).toBe(400);
      }
    });

    it('keeps Kitchen Staff out of employee management entirely', async () => {
      const response = await request(app.getHttpServer())
        .get(staffUrl(tenantA.restaurant.id))
        .set('Authorization', `Bearer ${kitchenTokenA}`);

      expect(response.status).toBe(403);
    });

    it("does not let one restaurant's Owner read or touch another's staff", async () => {
      const list = await request(app.getHttpServer())
        .get(staffUrl(tenantA.restaurant.id))
        .set('Authorization', `Bearer ${ownerTokenB}`);
      expect(list.status).toBe(404);

      const create = await request(app.getHttpServer())
        .post(staffUrl(tenantA.restaurant.id))
        .set('Authorization', `Bearer ${ownerTokenB}`)
        .send({
          email: uniqueEmail('cross-tenant'),
          password: 'a-long-enough-password',
          name: 'Cross Tenant',
          role: StaffRole.KITCHEN_STAFF,
        });
      expect(create.status).toBe(404);
    });

    it('lets a SYSTEM_ADMIN read any restaurant’s staff list', async () => {
      // Oversight, and only oversight: platform support can answer "who
      // has an account here?" without going through the Owner.
      const list = await request(app.getHttpServer())
        .get(staffUrl(tenantA.restaurant.id))
        .set('Authorization', `Bearer ${adminToken}`);

      expect(list.status).toBe(200);
      expect(
        (list.body as { data: SafeUserBody[] }).data.map((u) => u.email),
      ).toContain(managerA.email);
    });

    it('refuses a SYSTEM_ADMIN every change to a restaurant’s staff', async () => {
      // The other half of the rule, and the half that matters: these are
      // an employer's accounts. Creating and deleting them is a staffing
      // decision the platform has no standing to make — and an admin
      // password that could mint logins in every restaurant was a
      // standing risk in its own right.
      const create = await request(app.getHttpServer())
        .post(staffUrl(tenantB.restaurant.id))
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          email: uniqueEmail('admin-created'),
          password: 'a-long-enough-password',
          name: 'Admin Created Cook',
          role: StaffRole.KITCHEN_STAFF,
        });
      expect(create.status).toBe(403);

      const remove = await request(app.getHttpServer())
        .delete(staffUrl(tenantA.restaurant.id, `/${kitchenA.id}`))
        .set('Authorization', `Bearer ${adminToken}`);
      expect(remove.status).toBe(403);

      // And the refusal is real, not cosmetic: the account is untouched.
      const stillThere = await prisma.user.findUnique({
        where: { id: kitchenA.id },
      });
      expect(stillThere).not.toBeNull();
    });

    it('refuses a SYSTEM_ADMIN the credential routes too, including “sign in as”', async () => {
      // Restricting creates and deletes while leaving these open would be
      // theatre: an admin who can reset a password, or become the
      // account outright, has every power the restriction was meant to
      // remove.
      const calls: [string, () => request.Test][] = [
        [
          'mail a reset link',
          () =>
            request(app.getHttpServer())
              .post(
                staffUrl(
                  tenantA.restaurant.id,
                  `/${kitchenA.id}/password-reset-email`,
                ),
              )
              .set('Authorization', `Bearer ${adminToken}`),
        ],
        [
          'set a password',
          () =>
            request(app.getHttpServer())
              .patch(
                staffUrl(tenantA.restaurant.id, `/${kitchenA.id}/password`),
              )
              .set('Authorization', `Bearer ${adminToken}`)
              .send({ password: 'a-long-enough-password' }),
        ],
        [
          'sign in as',
          () =>
            request(app.getHttpServer())
              .post(
                staffUrl(tenantA.restaurant.id, `/${kitchenA.id}/impersonate`),
              )
              .set('Authorization', `Bearer ${adminToken}`),
        ],
      ];

      for (const [what, call] of calls) {
        const response = await call();
        expect([what, response.status]).toEqual([what, 403]);
      }
    });

    it('never deletes an Owner, or the caller’s own account', async () => {
      // Asked as the Manager, not the admin: since platform
      // administrators lost every write on this resource they are
      // refused on role grounds first, which would leave the rule under
      // test here — "an Owner row is not deletable through employee
      // management" — unexercised.
      const ownerDeletion = await request(app.getHttpServer())
        .delete(staffUrl(tenantA.restaurant.id, `/${tenantA.user.id}`))
        .set('Authorization', `Bearer ${managerTokenA}`);
      expect(ownerDeletion.status).toBe(403);

      const selfDeletion = await request(app.getHttpServer())
        .delete(staffUrl(tenantA.restaurant.id, `/${managerA.id}`))
        .set('Authorization', `Bearer ${managerTokenA}`);
      expect(selfDeletion.status).toBe(400);
    });

    // Runs after every test that authenticates as kitchenA: deleting the
    // account invalidates its token (JwtStrategy re-reads the user).
    it('lets an Owner remove a Kitchen Staff account', async () => {
      const removed = await request(app.getHttpServer())
        .delete(staffUrl(tenantA.restaurant.id, `/${kitchenA.id}`))
        .set('Authorization', `Bearer ${ownerTokenA}`);
      expect(removed.status).toBe(204);

      const list = await request(app.getHttpServer())
        .get(staffUrl(tenantA.restaurant.id))
        .set('Authorization', `Bearer ${ownerTokenA}`);
      expect(
        (list.body as { data: SafeUserBody[] }).data.map((u) => u.id),
      ).not.toContain(kitchenA.id);
    });

    it('frees the role for a new account once the old one is removed', async () => {
      // Same request that 409'd while kitchenA existed, now that the
      // Kitchen Staff slot is empty again — and a Manager may fill it.
      const created = await request(app.getHttpServer())
        .post(staffUrl(tenantA.restaurant.id))
        .set('Authorization', `Bearer ${managerTokenA}`)
        .send({
          email: uniqueEmail('replacement-cook'),
          password: 'a-long-enough-password',
          name: 'Replacement Cook',
          role: StaffRole.KITCHEN_STAFF,
        });

      expect(created.status).toBe(201);
      expect((created.body as { data: SafeUserBody }).data.role).toBe(
        StaffRole.KITCHEN_STAFF,
      );
    });
  });
});
