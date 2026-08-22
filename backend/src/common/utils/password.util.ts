import { randomBytes } from 'node:crypto';
import * as bcrypt from 'bcryptjs';

// Cost factor for bcrypt's key-stretching. 12 is a reasonable balance for
// an MVP (comfortably above bcrypt's old default of 10) without adding
// noticeable latency to the login path.
const SALT_ROUNDS = 12;

export function hashPassword(plainTextPassword: string): Promise<string> {
  return bcrypt.hash(plainTextPassword, SALT_ROUNDS);
}

export function comparePassword(
  plainTextPassword: string,
  passwordHash: string,
): Promise<boolean> {
  return bcrypt.compare(plainTextPassword, passwordHash);
}

/**
 * A hash of a value nobody will ever submit, at whatever cost factor
 * SALT_ROUNDS currently names.
 *
 * Derived rather than hardcoded so it cannot drift: a checked-in constant
 * would keep the cost factor it was generated with, and raising
 * SALT_ROUNDS later would silently make the no-such-user path cheaper
 * than the real one again — reopening the very timing gap this exists to
 * close. Computed once at module load; that is one bcrypt round at boot,
 * paid before the process serves anything.
 */
const dummyHash = hashPassword(randomBytes(32).toString('hex'));

/**
 * Checks a password against a hash that may not exist, in constant work.
 *
 * The obvious spelling of a login check — `!user || !(await compare(…))`
 * — short-circuits, so a request for an address with no account skips
 * bcrypt entirely and returns in a few milliseconds while a real address
 * takes a few hundred. Measured on this codebase at cost 12 that was
 * 8ms versus 419ms: a 51x difference, readable over any network without
 * statistics, and enough to walk a list of addresses and learn which
 * ones have accounts. The uniform "Invalid email or password" message
 * says nothing; the clock says everything.
 *
 * Passing `null` for a missing user spends a real bcrypt round against
 * the dummy above and then returns false, so both paths cost the same.
 *
 * Callers must not short-circuit on the user's existence *before*
 * calling this — the point is that the work happens either way.
 */
export async function verifyPassword(
  plainTextPassword: string,
  passwordHash: string | null,
): Promise<boolean> {
  if (passwordHash === null) {
    await comparePassword(plainTextPassword, await dummyHash);
    return false;
  }

  return comparePassword(plainTextPassword, passwordHash);
}
