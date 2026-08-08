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
});
