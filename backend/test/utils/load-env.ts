import { config } from 'dotenv';
import { resolve } from 'node:path';

/**
 * Loads `backend/.env` before any spec module is evaluated, then points
 * everything at the **test** Supabase project.
 *
 * Wired as a Jest `setupFiles` entry, which is the only hook that runs
 * early enough. Every e2e spec builds its Prisma client in its *module
 * body* — `const prisma = createTestPrismaClient()` sits above the
 * `beforeAll` — and pg captures the connection string eagerly, at
 * construction. A `beforeAll` that loaded the environment would already
 * be too late: the client would have been built against `undefined` and
 * would fail its first query with pg's famously opaque
 * "SASL: client password must be a string".
 *
 * `override: false` (dotenv's default) is deliberate: a DATABASE_URL
 * exported by CI must win over the checked-out `.env`.
 */
config({ path: resolve(__dirname, '../../.env') });

/**
 * The redirect, and the single most important thing in this file.
 *
 * The e2e suite does not merely read the database — it creates and
 * deletes Supabase Auth identities and drops whole restaurants on
 * teardown. Run against the live project it would delete real accounts,
 * and the failure would be silent: every spec would pass.
 *
 * So the test values are not a *fallback* for the real ones, they
 * **overwrite** them, unconditionally, before anything can read either.
 * By the time a spec builds a Prisma client or boots AppModule, the only
 * project reachable from this process is the test one. There is no code
 * path, and no ordering of imports, that leaves production addressable.
 *
 * Missing test variables are a hard failure rather than a fall-through
 * to production. That asymmetry is the whole design: forgetting to
 * configure the test project should stop the suite, never redirect it.
 */
const TEST_ENV_REDIRECTS: Record<string, string> = {
  DATABASE_URL: 'TEST_DATABASE_URL',
  SUPABASE_URL: 'TEST_SUPABASE_URL',
  SUPABASE_ANON_KEY: 'TEST_SUPABASE_ANON_KEY',
  SUPABASE_SERVICE_ROLE_KEY: 'TEST_SUPABASE_SERVICE_ROLE_KEY',
};

const missing = Object.values(TEST_ENV_REDIRECTS).filter(
  (name) => !process.env[name],
);

if (missing.length > 0) {
  throw new Error(
    `The e2e suite needs a dedicated Supabase test project, and these are ` +
      `not set: ${missing.join(', ')}.\n\n` +
      `It creates and deletes real Auth identities and drops whole ` +
      `restaurants on teardown, so it must never be pointed at the project ` +
      `serving users. Create a second Supabase project, apply migrations to ` +
      `it (DATABASE_URL=<test url> npx prisma migrate deploy), and put its ` +
      `URL, anon key, service-role key and database URL in backend/.env ` +
      `under the TEST_ names above.`,
  );
}

for (const [target, source] of Object.entries(TEST_ENV_REDIRECTS)) {
  process.env[target] = process.env[source];
}

/**
 * Last line of defence, in case someone later sets TEST_DATABASE_URL to
 * the production value by copy-paste. Compares the Supabase project ref,
 * which appears both as the API hostname's first label and as the
 * pooler username's suffix — so a mismatched pair (test API, production
 * database, or the reverse) is caught too, and that pairing is exactly
 * what a careless copy-paste gets wrong.
 */
assertTestProjectIsSelfConsistent();

function assertTestProjectIsSelfConsistent(): void {
  const apiRef = new URL(process.env.SUPABASE_URL!).hostname.split('.')[0];
  const dbRef = new URL(process.env.DATABASE_URL!).username
    .replace(/^postgres\./, '')
    .split(':')[0];

  // Self-hosted and non-pooler connection strings do not carry a ref in
  // the username. Nothing to compare, so nothing to assert.
  if (!dbRef || dbRef === 'postgres') {
    return;
  }

  if (apiRef !== dbRef) {
    throw new Error(
      `TEST_SUPABASE_URL points at project "${apiRef}" but TEST_DATABASE_URL ` +
        `points at project "${dbRef}". Auth identities would be created in ` +
        `one project and user rows in another, so nothing would be able to ` +
        `sign in — and if either is the production project, the suite would ` +
        `be deleting real data. Refusing to run.`,
    );
  }
}
