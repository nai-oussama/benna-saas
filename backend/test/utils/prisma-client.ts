import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';

/**
 * The Prisma client e2e specs use to seed and assert against the database
 * directly, alongside the one the application itself runs on.
 *
 * Prisma 7 removed the schema-level datasource URL, so every client needs
 * an explicit driver adapter — the same construction as
 * `src/database/prisma.service.ts`, which is why this exists rather than
 * each spec repeating it. The connection string is read here, at call
 * time, and pg captures it immediately: see `load-env.ts` for why the
 * environment must already be loaded by this point, and what used to go
 * wrong when it wasn't.
 *
 * Checked rather than passed through as `undefined`, because pg's failure
 * mode for a missing connection string is "SASL: SCRAM-SERVER-FIRST-
 * MESSAGE: client password must be a string" — thrown from the first
 * query, several layers deep, naming neither the variable nor the file
 * that forgot it.
 */
export function createTestPrismaClient(): PrismaClient {
  const connectionString = process.env.DATABASE_URL;

  if (!connectionString) {
    throw new Error(
      'DATABASE_URL is not set — test/utils/load-env.ts should have loaded ' +
        'it. Check that jest-e2e.json still lists it under `setupFiles`.',
    );
  }

  return new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
}
