import { createClient } from '@supabase/supabase-js';

/**
 * The Supabase Auth side of test fixtures.
 *
 * Separate from tenant-fixtures.ts because two different things need it:
 * seeding (which creates identities) and the specs that assert *about*
 * identities — that a deleted employee's account really is gone, that an
 * unconfirmed one cannot sign in.
 *
 * Reads the environment at call time, never at module load. load-env.ts
 * rewrites SUPABASE_* to the test project's values before any spec runs,
 * and a client built at import time could be constructed before that
 * happened — against production. Building lazily means the redirect has
 * always already run.
 */
let cached: ReturnType<typeof createClient> | null = null;

function admin(): ReturnType<typeof createClient> {
  if (cached) {
    return cached;
  }

  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !key) {
    throw new Error(
      'SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are not set — ' +
        'test/utils/load-env.ts should have redirected these to the test ' +
        'project. Check that jest-e2e.js still lists it under `setupFiles`.',
    );
  }

  cached = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  return cached;
}

/**
 * Creates the identity a fixture user signs in with.
 *
 * `confirmed` maps onto exactly the distinction the application makes.
 * True is how an Owner-created employee is provisioned — confirmed
 * outright, no mail sent, because the shared Manager and Kitchen logins
 * are routinely pointed at a mailbox nobody reads. False leaves the
 * address unconfirmed, and Supabase will then refuse to open a session
 * for it at all, which is precisely what the specs about the
 * verification gate want to assert.
 *
 * Note that `createUser` never sends mail either way, so a full e2e run
 * delivers nothing to anybody.
 */
export async function createTestAuthUser(
  email: string,
  password: string,
  confirmed: boolean,
): Promise<string> {
  const { data, error } = await admin().auth.admin.createUser({
    email,
    password,
    email_confirm: confirmed,
  });

  if (error || !data.user) {
    throw new Error(
      `Failed to create test auth identity for ${email}: ${error?.message ?? 'no user returned'}`,
    );
  }

  return data.user.id;
}

/**
 * Removes identities on teardown.
 *
 * Tolerant of ids that are already gone, because teardown runs after
 * specs that may themselves have deleted an account — that is the point
 * of several of them — and a fixture that threw on its own success
 * would be a poor fixture.
 *
 * Failures are swallowed with a warning rather than thrown. A leaked
 * identity in the test project is untidy; a teardown that throws masks
 * the actual assertion failure that a spec was reporting, which is far
 * worse. Use `purgeTestAuthUsers` to clean up after a crashed run.
 */
export async function deleteTestAuthUsers(ids: string[]): Promise<void> {
  for (const id of ids) {
    const { error } = await admin().auth.admin.deleteUser(id);

    if (error && error.code !== 'user_not_found') {
      console.warn(
        `Could not delete test auth identity ${id}: ${error.message}`,
      );
    }
  }
}

/**
 * Confirms an address that already has an identity, without a link.
 *
 * Stands in for "the Owner clicked the link in their email" for tests
 * whose subject is what happens *after* confirmation — the trial
 * countdown, the squatting rules — rather than the confirming itself.
 *
 * Registering through the API deliberately leaves the account
 * unconfirmed, and Supabase then refuses to open a session for it at
 * all. Marking only `users.emailVerifiedAt` is not enough and fails in a
 * confusing way: our own gate opens, but `signInWithPassword` still
 * refuses, so the request comes back 403 from a row that looks verified.
 * Both sides have to move, and this is the Supabase half.
 *
 * Redeeming a real recovery or confirmation link is a different thing
 * and is deliberately not offered here — that needs admin link
 * generation, and those assertions were removed rather than faked.
 */
export async function confirmTestAuthUser(email: string): Promise<void> {
  const { data, error: lookupError } = await admin().auth.admin.listUsers();

  if (lookupError) {
    throw new Error(
      `Could not list identities to confirm ${email}: ${lookupError.message}`,
    );
  }

  const found = data.users.find(
    (candidate) => candidate.email?.toLowerCase() === email.toLowerCase(),
  );

  if (!found) {
    throw new Error(`No Supabase identity for ${email} to confirm.`);
  }

  const { error } = await admin().auth.admin.updateUserById(found.id, {
    email_confirm: true,
  });

  if (error) {
    throw new Error(`Could not confirm ${email}: ${error.message}`);
  }
}

/** Whether an identity still exists — for specs asserting on deletion. */
export async function testAuthUserExists(id: string): Promise<boolean> {
  const { data, error } = await admin().auth.admin.getUserById(id);

  return !error && Boolean(data.user);
}

/**
 * Every identity the suite is allowed to delete, identified by domain.
 *
 * `.test` and `.example` are reserved by RFC 2606 and RFC 6761 — they
 * are guaranteed never to resolve and can never belong to a real
 * person, which is what makes a bulk delete against them safe. Fixture
 * users sit on `@example.test`; the registration specs mint their own
 * addresses on `@squat-test.example`, and matching only the first
 * silently left those behind.
 *
 * Matching on the reserved TLDs rather than an exact list means a spec
 * that invents a new test domain tomorrow is swept too, as long as it
 * follows the same convention.
 */
const DISPOSABLE_TLDS = ['.test', '.example'];

function isDisposableTestAddress(email: string | undefined): boolean {
  if (!email) {
    return false;
  }

  const domain = email.split('@')[1]?.toLowerCase() ?? '';

  return DISPOSABLE_TLDS.some((tld) => domain.endsWith(tld));
}

/**
 * Sweeps every identity the suite created, across all of its domains.
 *
 * A crashed or failing run leaves identities behind: Postgres rows go
 * with their restaurant on cascade, but nothing cascades into
 * `auth.users`, and a spec that fails in `beforeAll` never reaches its
 * teardown at all. This is the intended recovery, and it is safe
 * because it only ever touches reserved test domains.
 */
export async function purgeTestAuthUsers(): Promise<number> {
  let purged = 0;

  // listUsers takes no filter, so this walks pages. Fine for a cleanup
  // utility against a test project; never call it on a request path.
  for (let page = 1; ; page += 1) {
    const { data, error } = await admin().auth.admin.listUsers({
      page,
      perPage: 200,
    });

    if (error || data.users.length === 0) {
      break;
    }

    const fixtures = data.users.filter((user) =>
      isDisposableTestAddress(user.email),
    );

    await deleteTestAuthUsers(fixtures.map((user) => user.id));
    purged += fixtures.length;

    if (data.users.length < 200) {
      break;
    }
  }

  return purged;
}

/**
 * Deletes Storage objects a test uploaded. Best-effort, like the auth
 * cleanup above: a leftover test image costs a few bytes, a thrown
 * teardown hides the real failure.
 */
export async function removeTestStorageObjects(
  bucket: string,
  paths: string[],
): Promise<void> {
  if (paths.length === 0) {
    return;
  }

  await admin().storage.from(bucket).remove(paths);
}
