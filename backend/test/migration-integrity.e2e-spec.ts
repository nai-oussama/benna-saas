import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const BACKEND_ROOT = join(__dirname, '..');
const MIGRATIONS_DIR = join(BACKEND_ROOT, 'prisma', 'migrations');
const SCHEMA_PATH = join('prisma', 'schema.prisma');

/**
 * Migrations are the only thing that decides what shape production's data
 * is actually in, and this project writes some of them by hand. Nothing
 * else in the suite would notice a migration that does not match
 * schema.prisma: every other test talks to a database that was migrated
 * and then never questioned.
 *
 * Lives in the e2e suite because it needs the same live Postgres those
 * tests already require — no shadow database and no extra infrastructure.
 *
 * What it can and cannot prove is worth stating plainly. It compares the
 * *migrated database* against schema.prisma, so it catches the realistic
 * mistake: a hand-written migration that drifts from the model it is
 * supposed to implement. It cannot prove the migration *history* replays
 * cleanly from empty — that needs a shadow database, which Prisma would
 * create and drop on its own and which this project deliberately does not
 * configure.
 */
describe('Migration integrity', () => {
  function migrationDirectories(): string[] {
    return readdirSync(MIGRATIONS_DIR)
      .filter((entry) => statSync(join(MIGRATIONS_DIR, entry)).isDirectory())
      .sort();
  }

  it('has at least one migration, and every one carries a migration.sql', () => {
    const directories = migrationDirectories();

    expect(directories.length).toBeGreaterThan(0);

    for (const directory of directories) {
      const sql = join(MIGRATIONS_DIR, directory, 'migration.sql');

      expect(statSync(sql).isFile()).toBe(true);
      expect(readFileSync(sql, 'utf8').trim().length).toBeGreaterThan(0);
    }
  });

  it('names every migration with the sortable timestamp prefix Prisma applies in order', () => {
    // Prisma applies migrations in lexicographic order, so a directory
    // that does not sort by time is a directory that can be applied out
    // of order relative to the one it depends on.
    for (const directory of migrationDirectories()) {
      expect(directory).toMatch(/^\d{14}_[a-z0-9_]+$/);
    }
  });

  it('pins the provider, so a migration set cannot be replayed against a different engine', () => {
    const lock = readFileSync(
      join(MIGRATIONS_DIR, 'migration_lock.toml'),
      'utf8',
    );

    expect(lock).toMatch(/provider\s*=\s*"postgresql"/);
  });

  /**
   * The check that matters. `migrate diff` exits 0 when the two sides
   * agree and 2 when they do not (--exit-code), so a hand-written
   * migration that forgets a column, an index or a constraint present in
   * schema.prisma fails here instead of in production.
   */
  it('leaves no drift between the migrated database and schema.prisma', () => {
    let stdout = '';
    let exitCode = 0;

    try {
      stdout = execFileSync(
        'npx',
        [
          'prisma',
          'migrate',
          'diff',
          '--from-config-datasource',
          '--to-schema',
          SCHEMA_PATH,
          '--exit-code',
        ],
        {
          cwd: BACKEND_ROOT,
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe'],
        },
      );
    } catch (error) {
      const failure = error as { status?: number; stdout?: string };
      exitCode = failure.status ?? 1;
      stdout = failure.stdout ?? '';
    }

    // Reported rather than swallowed: the diff names exactly what is out
    // of step, and that is the whole value of the failure.
    expect(`${exitCode}\n${stdout}`).toContain('No difference detected');
    expect(exitCode).toBe(0);
  }, 120_000);
});
