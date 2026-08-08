import { randomUUID } from 'node:crypto';
import { PrismaClient, StaffRole } from '@prisma/client';
import { hashPassword } from '../../src/common/utils/password.util';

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
}

async function seedUser(
  prisma: PrismaClient,
  restaurantId: string | null,
  label: string,
  role: StaffRole,
): Promise<FixtureUser> {
  const email = `${label.toLowerCase()}-${role.toLowerCase()}-${restaurantId ?? 'admin'}-${randomUUID()}@example.test`;

  const user = await prisma.user.create({
    data: {
      restaurantId,
      email,
      passwordHash: await hashPassword(TENANT_FIXTURE_PASSWORD),
      name: `${label} ${role}`,
      role,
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
): Promise<TenantFixture> {
  const restaurant = await prisma.restaurant.create({
    data: {
      name: `${label} Restaurant`,
      currency: 'USD',
    },
  });

  const table = await prisma.table.create({
    data: {
      restaurantId: restaurant.id,
      tableNumber: '1',
    },
  });

  const user = await seedUser(prisma, restaurant.id, label, role);

  return { restaurant, table, user };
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
): Promise<FixtureUser> {
  return seedUser(prisma, restaurantId, label, role);
}

export async function teardownTenant(
  prisma: PrismaClient,
  fixture: TenantFixture,
): Promise<void> {
  // Deleting the restaurant cascades to its table/user rows (see
  // onDelete: Cascade in schema.prisma), so this alone is sufficient —
  // including any users added later via seedAdditionalUser.
  await prisma.restaurant.delete({ where: { id: fixture.restaurant.id } });
}
