// Prisma 7 CLI configuration (migrate, studio, db pull). This is separate
// from how PrismaClient connects at application runtime (see
// src/database/prisma.service.ts, which uses an explicit driver adapter) —
// this file only tells the CLI where the schema lives and how to reach the
// database for migrations/introspection.
import 'dotenv/config';
import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'ts-node prisma/seed.ts',
  },
  datasource: {
    // Migrations need a session-level connection. In serverless
    // deployments DATABASE_URL is Supabase's transaction pooler (port
    // 6543), which the API wants and `migrate` does not, so DIRECT_URL —
    // the session pooler or direct connection — takes precedence here.
    url: process.env.DIRECT_URL ?? process.env.DATABASE_URL,
  },
});
