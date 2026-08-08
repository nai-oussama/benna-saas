import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import {
  TenantFixture,
  seedTenant,
  teardownTenant,
} from './utils/tenant-fixtures';

/**
 * Baseline cross-tenant isolation suite (Phase 0).
 *
 * No HTTP endpoints exist yet (those start in Phase 1), so this asserts
 * the contract directly against Prisma: every query against a
 * tenant-scoped model must filter by restaurantId, and doing so must be
 * *sufficient* to prevent Restaurant A from ever seeing Restaurant B's
 * rows — including by guessing a valid ID.
 *
 * Per PROJECT_REQUIREMENTS.md's "Multi-Tenant Isolation Strategy", this
 * suite is written now and grows with every later phase rather than being
 * deferred — e.g. Phase 1 should add "Manager A's JWT cannot fetch
 * Restaurant B's table by ID" once auth/guards exist. This file should
 * never shrink as features are added.
 *
 * Requires a reachable Postgres with migrations applied — see
 * `docker compose -f docker-compose.dev.yml up -d` and
 * `npm run prisma:migrate:dev` in the backend README.
 */
describe('Tenant isolation (baseline)', () => {
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
  });
  let tenantA: TenantFixture;
  let tenantB: TenantFixture;

  beforeAll(async () => {
    tenantA = await seedTenant(prisma, 'A');
    tenantB = await seedTenant(prisma, 'B');
  });

  afterAll(async () => {
    await teardownTenant(prisma, tenantA);
    await teardownTenant(prisma, tenantB);
    await prisma.$disconnect();
  });

  it("never returns another tenant's tables from a restaurantId-scoped list query", async () => {
    const tablesForA = await prisma.table.findMany({
      where: { restaurantId: tenantA.restaurant.id },
    });
    const idsForA = tablesForA.map((t) => t.id);

    expect(idsForA).toContain(tenantA.table.id);
    expect(idsForA).not.toContain(tenantB.table.id);
  });

  it("never returns another tenant's staff users from a restaurantId-scoped list query", async () => {
    const usersForA = await prisma.user.findMany({
      where: { restaurantId: tenantA.restaurant.id },
    });
    const idsForA = usersForA.map((u) => u.id);

    expect(idsForA).toContain(tenantA.user.id);
    expect(idsForA).not.toContain(tenantB.user.id);
  });

  it('rejects a guessed cross-tenant table ID scoped to the wrong restaurant', async () => {
    // The exact query shape every service method must use: id AND
    // restaurantId together, never id alone. "Find by id, then trust it"
    // is the classic tenant-isolation bug this test exists to catch.
    const result = await prisma.table.findFirst({
      where: { id: tenantB.table.id, restaurantId: tenantA.restaurant.id },
    });

    expect(result).toBeNull();
  });

  it('rejects a guessed cross-tenant user ID scoped to the wrong restaurant', async () => {
    const result = await prisma.user.findFirst({
      where: { id: tenantB.user.id, restaurantId: tenantA.restaurant.id },
    });

    expect(result).toBeNull();
  });
});
