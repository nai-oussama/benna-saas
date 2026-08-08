import { PrismaClient, StaffRole } from '@prisma/client';

/**
 * A minimal, fully-seeded tenant: one restaurant with one table and one
 * staff user. Reused by every cross-tenant isolation test so each test
 * only has to name the fields it actually cares about.
 */
export interface TenantFixture {
  restaurant: { id: string };
  table: { id: string };
  user: { id: string };
}

export async function seedTenant(
  prisma: PrismaClient,
  label: string,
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

  const user = await prisma.user.create({
    data: {
      restaurantId: restaurant.id,
      email: `${label.toLowerCase()}-manager-${restaurant.id}@example.test`,
      passwordHash: 'not-a-real-hash',
      name: `${label} Manager`,
      role: StaffRole.MANAGER,
    },
  });

  return { restaurant, table, user };
}

export async function teardownTenant(
  prisma: PrismaClient,
  fixture: TenantFixture,
): Promise<void> {
  // Deleting the restaurant cascades to its table/user rows (see
  // onDelete: Cascade in schema.prisma), so this alone is sufficient.
  await prisma.restaurant.delete({ where: { id: fixture.restaurant.id } });
}
