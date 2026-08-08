import { User } from '@prisma/client';

/**
 * A User with passwordHash stripped out. Every response that leaves the
 * API — login, /auth/me, and any future user-facing endpoint — must use
 * this shape, never the raw Prisma User.
 */
export type SafeUser = Omit<User, 'passwordHash'>;

export function toSafeUser(user: User): SafeUser {
  return {
    id: user.id,
    restaurantId: user.restaurantId,
    email: user.email,
    name: user.name,
    role: user.role,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}
