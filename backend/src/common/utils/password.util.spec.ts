import { comparePassword, hashPassword } from './password.util';

describe('password.util', () => {
  it('hashes a password so it is never stored/compared in plaintext', async () => {
    const hash = await hashPassword('super-secret');

    expect(hash).not.toEqual('super-secret');
  });

  it('round-trips: the original password matches its own hash', async () => {
    const hash = await hashPassword('super-secret');

    await expect(comparePassword('super-secret', hash)).resolves.toBe(true);
  });

  it('rejects a wrong password against an existing hash', async () => {
    const hash = await hashPassword('super-secret');

    await expect(comparePassword('not-it', hash)).resolves.toBe(false);
  });

  /**
   * Hashes already in the database must keep verifying across a library
   * upgrade, and this is the only failure mode of one that would not
   * show up in any other test: every round-trip above hashes and
   * compares with the *same* version, so they pass no matter what the
   * stored format is. The fixture below was produced by bcryptjs 2.4.3,
   * the version this project ran until the dependency audit moved it to
   * 3.x, and is checked in precisely because nothing else pins the old
   * format.
   *
   * If this ever fails, every existing staff account has been locked out
   * — the login path cannot tell "wrong password" from "hash this build
   * can no longer read", and both surface as `false`.
   *
   * `$2a$` is the prefix bcryptjs 2.x wrote; 3.x writes `$2b$`. Both are
   * standard bcrypt and both verify, which is the whole point.
   */
  it('still verifies a hash written by the previous bcryptjs major', async () => {
    const legacyHash =
      '$2a$12$iQowabpagxNNyly1kZNOR.7DHlSgadA.gi18zlR86S7qmTWermMVG';

    expect(legacyHash.startsWith('$2a$')).toBe(true);
    await expect(
      comparePassword('Sup3r-Secret-Test-Password!', legacyHash),
    ).resolves.toBe(true);
    await expect(comparePassword('not-the-password', legacyHash)).resolves.toBe(
      false,
    );
  });
});
