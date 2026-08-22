import { config } from 'dotenv';
import { resolve } from 'node:path';

/**
 * Loads `backend/.env` before any spec module is evaluated.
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
 * Before this file existed, the suite only passed by accident. With
 * `maxWorkers: 1` every spec shares one process, so whichever spec ran
 * first and happened to import AppModule populated `process.env` (via
 * ConfigModule's own dotenv call) for everything that ran after it. Any
 * spec scheduled ahead of that one — `tenant-isolation.e2e-spec.ts`
 * asserts directly against Prisma and never builds an app — got an unset
 * DATABASE_URL and failed. Which spec that was came down to Jest's
 * file-ordering heuristics, so the suite's result depended on timing
 * cache state rather than on the code under test.
 *
 * `override: false` (dotenv's default) is deliberate: a DATABASE_URL
 * exported by CI must win over the checked-out `.env`.
 */
config({ path: resolve(__dirname, '../../.env') });

if (!process.env.DATABASE_URL) {
  throw new Error(
    'DATABASE_URL is not set. The e2e suite runs against a real Postgres — ' +
      'copy backend/.env.example to backend/.env (or export DATABASE_URL), ' +
      'start the database with `docker compose -f docker-compose.dev.yml up -d`, ' +
      'then apply migrations with `npm run prisma:migrate:dev`.',
  );
}
