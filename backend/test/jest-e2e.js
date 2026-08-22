/**
 * Jest configuration for the e2e suite.
 *
 * A .js file rather than .json so these notes can be real comments. The
 * JSON version carried them as `_comment_*` keys, which Jest does not
 * recognise and reported as six "Validation Warning: Unknown option"
 * blocks on every single run — enough noise to bury an actual failure.
 */
module.exports = {
  moduleFileExtensions: ['js', 'json', 'ts'],
  rootDir: '.',
  testEnvironment: 'node',
  testRegex: '.e2e-spec.ts$',
  transform: {
    '^.+\\.(t|j)s$': 'ts-jest',
  },

  // Loads backend/.env before any spec module body runs. Specs build
  // their Prisma client at module scope and pg captures the connection
  // string eagerly, so anything later (setupFilesAfterEnv, beforeAll) is
  // too late — see test/utils/load-env.ts for the full story.
  setupFiles: ['<rootDir>/utils/load-env.ts'],

  // Every suite seeds and tears down tenants in the same Postgres
  // database, so running them in parallel workers makes concurrent
  // restaurant deletes deadlock (Postgres 40P01) against each other's
  // cascade. These are integration tests against shared state, not
  // isolated units — they run serially.
  maxWorkers: 1,

  // Seeding a tenant hashes passwords with bcrypt, which is deliberately
  // slow; the default 5s hook timeout is not enough for a multi-tenant
  // beforeAll.
  testTimeout: 30000,
};
