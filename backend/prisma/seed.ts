// Local/dev bootstrap only. Registration (POST /auth/register) creates a
// restaurant with its Owner, and employees are provisioned from there by
// an Owner/Manager — but a dev database needs accounts of every role, a
// SYSTEM_ADMIN among them, without clicking through any of that. Also
// seeds the extra restaurants the public listing needs to look like a
// listing. Idempotent: safe to re-run, existing users are left untouched.
import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  PrismaClient,
  Restaurant,
  StaffRole,
  SubscriptionStatus,
} from '@prisma/client';
import { createClient } from '@supabase/supabase-js';
import { roleSlotFor } from '../src/users/staff-roles';

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});

// Seeding now writes to two stores: the identity goes to Supabase Auth,
// the authorization row to Postgres. Uses the service-role key directly
// rather than the app's SupabaseAdminService, because this script runs
// outside the Nest DI container.
const supabase = createClient(
  requiredEnv('SUPABASE_URL'),
  requiredEnv('SUPABASE_SERVICE_ROLE_KEY'),
  { auth: { persistSession: false, autoRefreshToken: false } },
);

function requiredEnv(name: string): string {
  const value = process.env[name];

  if (!value) {
    throw new Error(
      `${name} is required to seed. Seeding creates Supabase Auth identities, ` +
        'so it can no longer run against a bare Postgres database.',
    );
  }

  return value;
}

/**
 * Ensures a Supabase identity exists for an address and returns its id.
 *
 * Idempotent in the same spirit as the upsert below: re-running the seed
 * must not fail on accounts that are already there, and must not reset a
 * password somebody has since changed. So a taken address is resolved to
 * its existing id rather than treated as an error.
 *
 * Created with `email_confirm: true` — these are `.test` addresses no
 * mail server will ever deliver to, so there is no confirmation link to
 * click and an unconfirmed account would be one nobody could sign into.
 */
async function ensureAuthUser(email: string, password: string): Promise<string> {
  const { data, error } = await supabase.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });

  if (!error && data.user) {
    return data.user.id;
  }

  const alreadyExists =
    error?.code === 'email_exists' || error?.code === 'user_already_exists';

  if (!alreadyExists) {
    throw new Error(`Supabase createUser failed for ${email}: ${error?.message}`);
  }

  // listUsers takes no email filter, so the existing id comes from
  // auth.users directly — the same read AccountProvisioningService uses,
  // and for the same reason.
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT id::text AS id FROM auth.users WHERE lower(email) = lower(${email}) LIMIT 1
  `;

  const existingId = rows[0]?.id;

  if (!existingId) {
    throw new Error(
      `Supabase reports ${email} exists but auth.users has no such row`,
    );
  }

  return existingId;
}

const DEMO_RESTAURANT_NAME = 'Demo Restaurant';
const DEFAULT_SEED_PASSWORD = 'ChangeMe123!';

interface SeedUser {
  email: string;
  password: string;
  name: string;
  role: StaffRole;
  restaurantId: string | null;
}

interface SeedRestaurant {
  name: string;
  cuisine: string;
  description: string;
  address: string;
  phone: string;
  latitude: number;
  longitude: number;
  deliveryEnabled: boolean;
}

/**
 * The public discovery listing needs more than one restaurant before it
 * shows anything worth looking at — a single card can't demonstrate
 * "nearest" or "best rated". These sit a few kilometres apart around
 * central Algiers so distance sorting is visibly doing something when you
 * test with a location anywhere in the city.
 *
 * The first entry is the tenant every seeded staff account belongs to; the
 * rest exist purely as listing neighbours and have no staff users.
 */
const SEED_RESTAURANTS: SeedRestaurant[] = [
  {
    name: DEMO_RESTAURANT_NAME,
    cuisine: 'Algerian',
    description:
      'The demo tenant: a neighbourhood kitchen serving grills, tagines and mint tea.',
    address: '12 Rue Didouche Mourad, Alger Centre',
    phone: '+213 21 00 00 01',
    latitude: 36.7658,
    longitude: 3.0578,
    // Left off on the demo tenant on purpose: it's the restaurant whose
    // dashboard you sign into, so flipping the switch on /staff/restaurant
    // and watching the Delivery badge appear on /restaurants is the
    // shortest way to see the feature work end to end.
    deliveryEnabled: false,
  },
  {
    name: 'La Casbah Grill',
    cuisine: 'Grill & Barbecue',
    description:
      'Charcoal grills and merguez rolls, two streets up from the old fort.',
    address: '4 Rue Ahmed Bouzrina, Casbah',
    phone: '+213 21 00 00 02',
    latitude: 36.7853,
    longitude: 3.0596,
    deliveryEnabled: true,
  },
  {
    name: 'Bab El Oued Pizzeria',
    cuisine: 'Neapolitan Pizza',
    description: 'Wood-fired pizza, calzones and a very short wine list.',
    address: '30 Boulevard Said Touati, Bab El Oued',
    phone: '+213 21 00 00 03',
    latitude: 36.7947,
    longitude: 3.0501,
    deliveryEnabled: true,
  },
  {
    name: 'Sidi Fredj Seafood',
    cuisine: 'Seafood',
    description:
      'Whatever the boats brought in, grilled whole and served by the marina.',
    address: 'Port de Sidi Fredj, Staoueli',
    phone: '+213 21 00 00 04',
    latitude: 36.7615,
    longitude: 2.8442,
    deliveryEnabled: false,
  },
];

/**
 * Idempotent by name: an existing restaurant keeps its own edits (staff may
 * have changed the address or uploaded a logo through the dashboard) and
 * only gains the discovery fields that are still empty.
 *
 * deliveryEnabled is deliberately absent from the update below: it's the
 * restaurant's own delivery-vs-showcase decision, and re-running the seed
 * must never flip a choice someone made in the dashboard back to the
 * seeded value. It's only set when the row is first created.
 */
async function findOrCreateRestaurant(
  seed: SeedRestaurant,
): Promise<Restaurant> {
  const existing = await prisma.restaurant.findFirst({
    where: { name: seed.name },
  });

  if (existing) {
    // Re-running the seed against a database from before billing existed
    // must not leave a restaurant without a subscription — the guard
    // would refuse every request against it. upsert, so a re-seed never
    // resets a subscription that is already there.
    await prisma.subscription.upsert({
      where: { restaurantId: existing.id },
      create: {
        restaurantId: existing.id,
        status: SubscriptionStatus.ACTIVE,
        startedAt: new Date(),
        expiresAt: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
      },
      update: {},
    });

    return prisma.restaurant.update({
      where: { id: existing.id },
      data: {
        cuisine: existing.cuisine ?? seed.cuisine,
        description: existing.description ?? seed.description,
        address: existing.address ?? seed.address,
        phone: existing.phone ?? seed.phone,
        latitude: existing.latitude ?? seed.latitude,
        longitude: existing.longitude ?? seed.longitude,
      },
    });
  }

  return prisma.restaurant.create({
    data: {
      ...seed,
      currency: 'DZD',
      // A seeded restaurant needs a subscription like any other: the
      // API's billing guard is fail-closed, so a dev database whose
      // restaurants had no subscription row would answer 402 to every
      // request and look thoroughly broken.
      //
      // ACTIVE for a year rather than a trial, so a development
      // environment doesn't quietly stop working two weeks after it was
      // seeded. Real restaurants get their trial from
      // SubscriptionsService.provision; nothing here goes near that
      // path, and no trial claim is written, so seeding cannot consume
      // a real business's free trial.
      subscription: {
        create: {
          status: SubscriptionStatus.ACTIVE,
          startedAt: new Date(),
          expiresAt: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
        },
      },
    },
  });
}

/**
 * Refuses to run against a production database.
 *
 * Everything below writes accounts whose passwords are in this file, in
 * git, and printed to stdout when they are created — including a
 * SYSTEM_ADMIN, the one role that reaches every tenant on the platform.
 * That is exactly right for a dev box and catastrophic anywhere else,
 * and the difference between the two was, until now, a comment at the
 * top of the file saying "local/dev bootstrap only".
 *
 * A comment does not survive `prisma migrate deploy && prisma db seed`
 * in a release pipeline, which is a normal thing to write and a normal
 * thing to copy from a tutorial. `prisma.config.ts` wires `db seed`
 * straight to this script, so the only thing standing between a
 * production DATABASE_URL and a platform-admin account with a published
 * password was that nobody had typed the command yet.
 *
 * The override exists because "never in production" is occasionally
 * wrong — restoring a demo environment that happens to run with
 * NODE_ENV=production — and because a deliberate, explicit variable is
 * a decision somebody made, while an unguarded script is an accident
 * waiting for a pipeline.
 */
function assertNotProduction(): void {
  if (process.env.NODE_ENV !== 'production') {
    return;
  }

  if (process.env.ALLOW_PRODUCTION_SEED === 'true') {
    console.warn(
      'ALLOW_PRODUCTION_SEED=true — seeding a production database with ' +
        'accounts whose passwords are public. Rotate every one of them.',
    );
    return;
  }

  throw new Error(
    'Refusing to seed: NODE_ENV=production. This script creates accounts ' +
      '(including a SYSTEM_ADMIN) with passwords committed to the ' +
      'repository. If you genuinely mean to do this, set ' +
      'ALLOW_PRODUCTION_SEED=true and rotate every seeded password ' +
      'immediately afterwards.',
  );
}

async function main(): Promise<void> {
  assertNotProduction();

  const [restaurant] = await Promise.all(
    SEED_RESTAURANTS.map((seed) => findOrCreateRestaurant(seed)),
  );

  console.log(
    `Seeded ${SEED_RESTAURANTS.length} restaurants for the public listing`,
  );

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
    // Two of them, unlike every other role: SERVER is the one role a
    // restaurant may hold several accounts of, and a dev database wants
    // enough of them to actually exercise "two servers, one order" — the
    // race that Order.servedById and the compare-and-set in
    // OrdersService.updateStatus exist to settle.
    {
      email: 'amina@demo-restaurant.test',
      password: DEFAULT_SEED_PASSWORD,
      name: 'Amina (Server)',
      role: StaffRole.SERVER,
      restaurantId: restaurant.id,
    },
    {
      email: 'yacine@demo-restaurant.test',
      password: DEFAULT_SEED_PASSWORD,
      name: 'Yacine (Server)',
      role: StaffRole.SERVER,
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
    // Upserted rather than "create, or skip if it exists".
    //
    // Verification is a hard gate: an account with a null
    // `emailVerifiedAt` cannot sign in at all and cannot reach a single
    // protected route (see AuthService.login and EmailVerifiedGuard).
    // That gate is exactly right for a real self-service registration —
    // which still creates its Owner unverified and mails a link, and is
    // untouched by anything here — and useless for these accounts: they
    // are `.test` addresses no mail server will ever deliver to, so
    // there is no link to click and no way out of the unverified state.
    //
    // Creating them verified was therefore always the intent, but a
    // create-or-skip loop only applied it to rows it created. A database
    // seeded before verification became mandatory kept its unverified
    // accounts forever, since every later run skipped them — a demo
    // dataset nobody could log into, fixable only by editing the
    // database by hand. The upsert corrects that state on every run.
    //
    // What the update deliberately does *not* touch is the password: a
    // re-seed must never silently reset one somebody has changed. Role,
    // slot and tenancy stay put for the same reason — this repairs the
    // one field that locks an account out, and nothing else.
    const authUserId = await ensureAuthUser(seedUser.email, seedUser.password);

    // Repairs a row whose id no longer matches its Supabase identity.
    //
    // Two ways to get here. The Supabase cutover is the obvious one:
    // accounts predating it were keyed on an id this database invented,
    // and there is no identity anywhere with that id — so they cannot
    // sign in and no amount of updating other columns will change that.
    // The other is an identity deleted out-of-band in the dashboard and
    // recreated, which mints a fresh uuid for the same address.
    //
    // Either way the pairing is broken and the row is dead weight. The
    // upsert below cannot fix it, because it matches on email and its
    // update branch cannot move a primary key. Deleting lets the create
    // branch rebuild the row against the right id; the restaurant, its
    // menu and its orders are untouched, since users are children of
    // restaurants and every other reference to a user is SetNull.
    const mismatched = await prisma.user.findFirst({
      where: { email: seedUser.email, id: { not: authUserId } },
      select: { id: true },
    });

    if (mismatched) {
      await prisma.user.delete({ where: { id: mismatched.id } });
      console.log(
        `Re-keyed ${seedUser.email}: ${mismatched.id} -> ${authUserId} (Supabase identity)`,
      );
    }

    const user = await prisma.user.upsert({
      where: { email: seedUser.email },
      update: { emailVerifiedAt: new Date() },
      create: {
        id: authUserId,
        email: seedUser.email,
        name: seedUser.name,
        role: seedUser.role,
        // Must be derived, never hardcoded — it's what the
        // one-account-per-role index keys on. See users/staff-roles.ts.
        roleSlot: roleSlotFor(seedUser.role),
        restaurantId: seedUser.restaurantId,
        emailVerifiedAt: new Date(),
      },
      select: { createdAt: true, updatedAt: true },
    });

    // A row whose createdAt and updatedAt still match was created by
    // this call; anything else was already there and has just had its
    // verification confirmed.
    const created = user.createdAt.getTime() === user.updatedAt.getTime();

    console.log(
      created
        ? `Seeded ${seedUser.role} -> ${seedUser.email} / ${seedUser.password}`
        : `Verified existing ${seedUser.role} -> ${seedUser.email} (password unchanged)`,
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
