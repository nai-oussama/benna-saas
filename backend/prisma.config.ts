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
    url: process.env.DATABASE_URL,
  },
});
