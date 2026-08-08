// Local/dev bootstrap only. There is no self-service staff signup by
// design (see PROJECT_REQUIREMENTS.md — employees are provisioned by an
// Owner/Manager, not a public registration endpoint), so the very first
// staff accounts have to come from somewhere. Idempotent: safe to re-run,
// existing users are left untouched.
import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, Restaurant, StaffRole } from '@prisma/client';
import { hashPassword } from '../src/common/utils/password.util';

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});

const DEMO_RESTAURANT_NAME = 'Demo Restaurant';
const DEFAULT_SEED_PASSWORD = 'ChangeMe123!';

interface SeedUser {
  email: string;
  password: string;
  name: string;
  role: StaffRole;
  restaurantId: string | null;
}

async function findOrCreateDemoRestaurant(): Promise<Restaurant> {
  const existing = await prisma.restaurant.findFirst({
    where: { name: DEMO_RESTAURANT_NAME },
  });

  if (existing) {
    return existing;
  }

  return prisma.restaurant.create({
    data: { name: DEMO_RESTAURANT_NAME, currency: 'USD' },
  });
}

async function main(): Promise<void> {
  const restaurant = await findOrCreateDemoRestaurant();

  const seedUsers: SeedUser[] = [
    {
      email: process.env.SEED_OWNER_EMAIL ?? 'owner@demo-restaurant.test',
      password: process.env.SEED_OWNER_PASSWORD ?? DEFAULT_SEED_PASSWORD,
      name: 'Demo Owner',
      role: StaffRole.OWNER,
      restaurantId: restaurant.id,
    },
    {
      email: 'manager@demo-restaurant.test',
      password: DEFAULT_SEED_PASSWORD,
      name: 'Demo Manager',
      role: StaffRole.MANAGER,
      restaurantId: restaurant.id,
    },
    {
      email: 'kitchen@demo-restaurant.test',
      password: DEFAULT_SEED_PASSWORD,
      name: 'Demo Kitchen Staff',
      role: StaffRole.KITCHEN_STAFF,
      restaurantId: restaurant.id,
    },
    {
      email: 'admin@platform.test',
      password: DEFAULT_SEED_PASSWORD,
      name: 'Platform Admin',
      role: StaffRole.SYSTEM_ADMIN,
      restaurantId: null,
    },
  ];

  for (const seedUser of seedUsers) {
    const existing = await prisma.user.findUnique({
      where: { email: seedUser.email },
    });

    if (existing) {
      console.log(`Skipped (already exists): ${seedUser.email}`);
      continue;
    }

    await prisma.user.create({
      data: {
        email: seedUser.email,
        passwordHash: await hashPassword(seedUser.password),
        name: seedUser.name,
        role: seedUser.role,
        restaurantId: seedUser.restaurantId,
      },
    });

    console.log(
      `Seeded ${seedUser.role} -> ${seedUser.email} / ${seedUser.password}`,
    );
  }
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => {
    void prisma.$disconnect();
  });
