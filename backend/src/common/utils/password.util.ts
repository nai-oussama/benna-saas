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
