import { randomUUID } from 'node:crypto';
import { PrismaClient, StaffRole, SubscriptionStatus } from '@prisma/client';
import { hashPassword } from '../../src/common/utils/password.util';
import { roleSlotFor } from '../../src/users/staff-roles';

// Fixed so every seeded fixture's user can log in through the real
// POST /auth/login endpoint in HTTP-level tests without each test having
// to know/generate its own password.
export const TENANT_FIXTURE_PASSWORD = 'Sup3r-Secret-Test-Password!';

export interface FixtureUser {
  id: string;
  email: string;
  password: string;
  role: StaffRole;
}

export interface SeedUserOptions {
  /**
   * Whether the account's address is already confirmed. Defaults to
   * true — see seedUser for why that has to be the default.
   */
  verified?: boolean;
}

/**
 * A minimal, fully-seeded tenant: one restaurant with one table and one
 * staff user (with a real, loggable-in password hash). Reused by every
 * cross-tenant isolation test so each test only has to name the fields
 * it actually cares about.
 */
export interface TenantFixture {
  restaurant: { id: string; name: string };
  table: { id: string };
  user: FixtureUser;
  subscription: { id: string };
}

export interface SeedTenantOptions {
  /**
   * The subscription the tenant starts with. Defaults to a paid, active
   * one that expires far in the future — because SubscriptionGuard is
   * fail-closed, so a fixture without a current subscription would make
   * every suite in the project fail on setup with 402 rather than test
   * what it is about.
   *
   * Suites that *are* about billing pass something else: an expired row
   * to prove the restaurant is locked out of paid features, a trial to
   * count the days left. Note the asymmetry with real signups — a
   * fixture's subscription writes no TrialClaim, so seeding a tenant
   * never consumes a business's one free trial (see
   * SubscriptionsService.provision, which is the only thing that does).
   */
  subscription?: {
    status?: SubscriptionStatus;
    trialStartedAt?: Date | null;
    trialEndsAt?: Date | null;
    startedAt?: Date | null;
    expiresAt?: Date | null;
  };
}

const YEAR_MS = 365 * 24 * 60 * 60 * 1000;

/**
 * A phone number no other test run will produce.
 *
 * Registration requires one, and the free trial is claimed against it
 * (see business-identity.util.ts) — so a fixed number in a spec would
 * grant a trial on the first run of the suite and refuse it on every
 * run after, since TrialClaim rows deliberately outlive the restaurants
 * that made them. Randomizing keeps each run's business genuinely new.
 *
 * Specs that are *about* the trial rule pass the same number twice on
 * purpose; that is exactly what they are testing.
 */
export function uniqueTestPhone(): string {
  const digits = Math.floor(Math.random() * 1_000_000_00)
    .toString()
    .padStart(8, '0');

  return `05${digits}`;
}

/**
 * Removes the trial claims a test's registrations left behind. Needed
 * because the claim survives the restaurant on purpose — the suite has
 * to clean up what production is designed to keep.
 */
export async function clearTrialClaims(
  prisma: PrismaClient,
  phones: string[],
): Promise<void> {
  if (phones.length === 0) {
    return;
  }

  await prisma.trialClaim.deleteMany({
    where: {
      value: { in: phones.map((phone) => phone.replace(/\D/g, '').slice(-9)) },
    },
  });
}

async function seedUser(
  prisma: PrismaClient,
  restaurantId: string | null,
  label: string,
  role: StaffRole,
  options: SeedUserOptions = {},
): Promise<FixtureUser> {
  // The local part has to stay under 64 characters or LoginDto's @IsEmail
  // rejects it and every HTTP-level login in the suite 400s. Interpolating
  // the full restaurantId *and* a full UUID blew past that, so uniqueness
  // comes from a short random suffix instead — 16 hex chars is still far
  // more than enough to keep parallel suites from colliding on the User
  // email unique constraint.
  const suffix = randomUUID().replace(/-/g, '').slice(0, 16);
  const email = `${label}-${role}-${suffix}@example.test`.toLowerCase();

  const user = await prisma.user.create({
    data: {
      restaurantId,
      email,
      passwordHash: await hashPassword(TENANT_FIXTURE_PASSWORD),
      name: `${label} ${role}`,
      role,
      // Derived, never hardcoded — this is the column the
      // one-account-per-role index keys on, and seeding it by hand would
      // let fixtures create a second Manager the API would refuse.
      roleSlot: roleSlotFor(role),
      // Verified by default, because verification is a hard gate: an
      // unverified fixture can't log in and can't touch a single
      // protected route (see EmailVerifiedGuard), so every suite that
      // isn't specifically *about* verification would fail on setup.
      // These stand in for established accounts, which is what the rest
      // of the suite means by "a Manager". Pass `verified: false` to
      // seed one deliberately stuck outside the gate.
      emailVerifiedAt: options.verified === false ? null : new Date(),
    },
  });

  return {
    id: user.id,
    email: user.email,
    password: TENANT_FIXTURE_PASSWORD,
    role: user.role,
  };
}

export async function seedTenant(
  prisma: PrismaClient,
  label: string,
  role: StaffRole = StaffRole.MANAGER,
  options: SeedTenantOptions = {},
): Promise<TenantFixture> {
  const restaurant = await prisma.restaurant.create({
    data: {
      name: `${label} Restaurant`,
      currency: 'USD',
    },
  });

  const now = new Date();
  const subscription = await prisma.subscription.create({
    data: {
      restaurantId: restaurant.id,
      status: options.subscription?.status ?? SubscriptionStatus.ACTIVE,
      trialStartedAt: options.subscription?.trialStartedAt ?? null,
      trialEndsAt: options.subscription?.trialEndsAt ?? null,
      startedAt:
        options.subscription?.startedAt === undefined
          ? now
          : options.subscription.startedAt,
      expiresAt:
        options.subscription?.expiresAt === undefined
          ? new Date(now.getTime() + YEAR_MS)
          : options.subscription.expiresAt,
    },
  });

  const table = await prisma.table.create({
    data: {
      restaurantId: restaurant.id,
      tableNumber: '1',
    },
  });

  const user = await seedUser(prisma, restaurant.id, label, role);

  return { restaurant, table, user, subscription };
}

/**
 * Adds a second (or third...) staff user to an already-seeded tenant, for
 * tests that need multiple roles within the same restaurant (e.g. "a
 * Manager can do X, but a Kitchen Staff in the same restaurant cannot").
 */
export function seedAdditionalUser(
  prisma: PrismaClient,
  restaurantId: string,
  label: string,
  role: StaffRole,
  options: SeedUserOptions = {},
): Promise<FixtureUser> {
  return seedUser(prisma, restaurantId, label, role, options);
}

/**
 * The one role with no restaurant of its own, so it can't come from a
 * tenant fixture. Needed by any suite that exercises platform-side
 * administration — payment review, above all.
 *
 * Returned users must be cleaned up by the caller (there is no tenant to
 * cascade them away).
 */
export async function seedSystemAdmin(
  prisma: PrismaClient,
  label: string,
): Promise<FixtureUser> {
  return seedUser(prisma, null, label, StaffRole.SYSTEM_ADMIN);
}

export async function teardownTenant(
  prisma: PrismaClient,
  fixture: TenantFixture,
): Promise<void> {
  // Order items have to go first, by hand. Deleting the restaurant
  // cascades down two paths that meet at OrderItem — restaurant -> orders
  // -> order_items (Cascade), and restaurant -> menu_items, where
  // order_items.menuItemId is Restrict (deliberately: an order's history
  // must outlive a menu change, see schema.prisma). Whichever path
  // Postgres happens to walk first decides whether the delete succeeds,
  // so any suite that placed an order tears down non-deterministically
  // unless the order rows are cleared up front.
  await prisma.orderItem.deleteMany({
    where: { order: { restaurantId: fixture.restaurant.id } },
  });
  await prisma.order.deleteMany({
    where: { restaurantId: fixture.restaurant.id },
  });

  // Trial claims survive their restaurant on purpose (SetNull — that is
  // what stops a deleted-and-recreated business from earning a second
  // free trial), so a fixture has to clear its own or a suite that
  // registers the same phone number twice would poison the next run.
  await prisma.trialClaim.deleteMany({
    where: { restaurantId: fixture.restaurant.id },
  });

  // The rest cascades from here — tables, users (including any added
  // later via seedAdditionalUser), categories, menu items, server calls.
  await prisma.restaurant.delete({ where: { id: fixture.restaurant.id } });
}
