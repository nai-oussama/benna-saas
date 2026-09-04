/**
 * Sweeps identities and rows that lost their other half.
 *
 * Provisioning an account writes to two stores that no foreign key can
 * span: the identity to `auth.users`, the authorization row to
 * `public.users`, paired only by a shared id (see the User.id comment in
 * schema.prisma). AccountProvisioningService.withAuthUser keeps them
 * together by deleting the identity when the row fails to materialise —
 * but that compensating delete can itself fail, and it says so:
 *
 *     Orphaned Supabase auth user left behind: id=… email=…
 *     It cannot sign in (no users row), and the next registration for
 *     this address will reclaim it.
 *
 * "The next registration will reclaim it" is true and is usually enough
 * — reclaimEmail sweeps the address on the way past. But it only fires
 * if somebody registers that address again. An orphan for an address
 * nobody retries is never collected by anything, and this script is what
 * collects it.
 *
 * ## Two kinds of debris, treated very differently
 *
 * **Auth-only** — an identity with no row. This is the crashed-create
 * case above. It is inert: AuthService.login finds no row for the
 * subject and refuses with the same words as a wrong password, so the
 * identity opens nothing. It is still worth removing, because it holds
 * the address hostage in Supabase against a genuine future signup.
 * Deleted by this script under `--apply`.
 *
 * **Row-only** — a row with no identity. Reported, never deleted, and
 * the asymmetry is deliberate: a `public.users` row is referenced by
 * orders served, payments submitted and subscription events (all
 * SetNull, precisely so that history outlives the employee), so deleting
 * one silently rewrites a restaurant's records. It is also the shape a
 * half-finished *deletion* leaves behind — removeStaffUser deletes the
 * row first — so the safe reading is "somebody was mid-delete", not
 * "this is garbage". A human decides.
 *
 * ## Why an age threshold rather than a plain join
 *
 * A two-phase create is *supposed* to spend a moment in exactly the
 * auth-only state, between `createUser` returning and the row being
 * inserted. A sweep with no minimum age races live registrations and
 * deletes the identity out from under one that is about to succeed —
 * turning a healthy signup into a Supabase identity that vanished
 * mid-flight. `--min-age-minutes` (default 60) is what keeps the sweep
 * looking only at wreckage that has stopped moving.
 *
 * ## Usage
 *
 *   npm run sweep:orphans                      # dry run, changes nothing
 *   npm run sweep:orphans -- --apply           # delete auth-only orphans
 *   npm run sweep:orphans -- --min-age-minutes=180
 *
 * Dry run is the default on purpose: this is a destructive tool pointed
 * at an auth store, and the version of it that deletes should be the one
 * you had to ask for.
 */
import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { createClient } from '@supabase/supabase-js';

interface AuthOnlyOrphan {
  id: string;
  email: string | null;
  createdAt: Date;
}

interface RowOnlyOrphan {
  id: string;
  email: string;
  role: string;
  restaurantId: string | null;
  createdAt: Date;
}

const DEFAULT_MIN_AGE_MINUTES = 60;

function requiredEnv(name: string): string {
  const value = process.env[name];

  if (!value) {
    throw new Error(
      `${name} is required. This script reconciles Supabase Auth against ` +
        'Postgres and cannot run against either one alone.',
    );
  }

  return value;
}

interface Options {
  apply: boolean;
  minAgeMinutes: number;
}

function parseArgs(argv: string[]): Options {
  const apply = argv.includes('--apply');
  const ageArg = argv.find((arg) => arg.startsWith('--min-age-minutes='));
  const minAgeMinutes = ageArg
    ? Number(ageArg.split('=')[1])
    : DEFAULT_MIN_AGE_MINUTES;

  if (!Number.isFinite(minAgeMinutes) || minAgeMinutes < 0) {
    throw new Error(
      `--min-age-minutes must be a non-negative number, got "${ageArg}"`,
    );
  }

  return { apply, minAgeMinutes };
}

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: requiredEnv('DATABASE_URL') }),
});

const supabase = createClient(
  requiredEnv('SUPABASE_URL'),
  requiredEnv('SUPABASE_SERVICE_ROLE_KEY'),
  { auth: { persistSession: false, autoRefreshToken: false } },
);

/**
 * Identities with no row, read with the same direct `auth.users` query
 * AccountProvisioningService uses, and for the same reason: the admin
 * API paginates and takes no filter, so answering this through it means
 * walking every page of every user in the project.
 *
 * `deleted_at IS NULL` because a soft-deleted identity is already gone
 * as far as Supabase is concerned, and re-deleting it is noise.
 */
function findAuthOnlyOrphans(minAgeMinutes: number): Promise<AuthOnlyOrphan[]> {
  return prisma.$queryRaw<AuthOnlyOrphan[]>`
    SELECT au.id::text AS id, au.email, au.created_at AS "createdAt"
    FROM auth.users au
    LEFT JOIN public.users pu ON pu.id = au.id::text
    WHERE pu.id IS NULL
      AND au.deleted_at IS NULL
      AND au.created_at < now() - make_interval(mins => ${minAgeMinutes}::int)
    ORDER BY au.created_at
  `;
}

/** Rows with no identity. Reported only — see the header. */
function findRowOnlyOrphans(minAgeMinutes: number): Promise<RowOnlyOrphan[]> {
  return prisma.$queryRaw<RowOnlyOrphan[]>`
    SELECT pu.id, pu.email, pu.role::text AS role,
           pu."restaurantId" AS "restaurantId", pu."createdAt" AS "createdAt"
    FROM public.users pu
    LEFT JOIN auth.users au ON au.id::text = pu.id
    WHERE au.id IS NULL
      AND pu."createdAt" < now() - make_interval(mins => ${minAgeMinutes}::int)
    ORDER BY pu."createdAt"
  `;
}

function describe(orphan: AuthOnlyOrphan | RowOnlyOrphan): string {
  return `  ${orphan.id}  ${orphan.email ?? '(no address)'}  created ${orphan.createdAt.toISOString()}`;
}

async function main(): Promise<void> {
  const { apply, minAgeMinutes } = parseArgs(process.argv.slice(2));

  console.log(
    `Sweeping accounts orphaned for more than ${minAgeMinutes} minute(s).`,
  );
  console.log(
    apply
      ? 'Mode: APPLY — auth-only orphans will be deleted.'
      : 'Mode: dry run — nothing will be changed. Pass --apply to delete.',
  );

  const [authOnly, rowOnly] = await Promise.all([
    findAuthOnlyOrphans(minAgeMinutes),
    findRowOnlyOrphans(minAgeMinutes),
  ]);

  console.log(
    `\nAuth-only orphans (identity with no users row): ${authOnly.length}`,
  );
  authOnly.forEach((orphan) => console.log(describe(orphan)));

  console.log(
    `\nRow-only orphans (users row with no identity): ${rowOnly.length}`,
  );
  rowOnly.forEach((orphan) => console.log(describe(orphan)));

  if (rowOnly.length > 0) {
    // Never deleted automatically. Named loudly instead, because the
    // account cannot sign in either way and the operator needs to decide
    // whether it is wreckage or an interrupted removal.
    console.log(
      '\n  ^ Not deleted. A users row carries history (orders served, payments ' +
        '\n    submitted, subscription events) and may be a removeStaffUser that ' +
        '\n    stopped halfway. Re-running the delete, or re-provisioning an ' +
        '\n    identity for it, is a human decision.',
    );
  }

  if (!apply) {
    console.log(
      `\nDry run complete. ${authOnly.length} identity/identities would be deleted.`,
    );
    return;
  }

  let deleted = 0;
  const failures: string[] = [];

  for (const orphan of authOnly) {
    // One at a time, and a failure is recorded rather than thrown: a
    // single identity Supabase refuses to delete must not abandon the
    // rest of the sweep.
    const { error } = await supabase.auth.admin.deleteUser(orphan.id);

    if (error) {
      failures.push(
        `${orphan.id} (${orphan.email ?? 'no address'}): ${error.message}`,
      );
      continue;
    }

    deleted += 1;
    console.log(
      `Deleted identity ${orphan.id} (${orphan.email ?? 'no address'})`,
    );
  }

  console.log(
    `\nDeleted ${deleted} of ${authOnly.length} auth-only orphan(s).`,
  );

  if (failures.length > 0) {
    console.error(`\n${failures.length} deletion(s) failed:`);
    failures.forEach((failure) => console.error(`  ${failure}`));
    process.exitCode = 1;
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
