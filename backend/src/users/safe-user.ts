import { User } from '@prisma/client';

/**
 * The publishable shape of a User. Every response that leaves the API —
 * login, /auth/me, and any future user-facing endpoint — must use this,
 * never the raw Prisma User.
 *
 * There is no longer a passwordHash to strip: credentials live in
 * Supabase Auth now, and this table holds only authorization facts.
 * What remains excluded is excluded for the reasons below.
 *
 * roleSlot is dropped because it isn't a secret,
 * it's noise. The column exists only so a unique index can express "one
 * account per role, except servers" (see schema.prisma); it always either
 * repeats `role` or is null, and a client that read it instead of `role`
 * would break the day another role goes multi-seat.
 *
 * passwordChangedAt goes for both reasons at once. It's the cutoff that
 * decides which JWTs are still honoured (see JwtStrategy), so publishing
 * it hands an attacker the exact instant a session became invalid — and
 * no client has any use for it anyway. sessionsRevokedAt is the second
 * such cutoff (set by signing out) and is withheld for exactly the same
 * reason: between them they describe when every outstanding token for
 * this account stopped working, which is intelligence about the account
 * holder's sessions and of no use to a client. emailVerifiedAt, by contrast,
 * stays: it's the field a client reads off /auth/me to tell an account
 * that is merely stuck behind verification from one that is signed out
 * (see EmailVerifiedGuard).
 */
export type SafeUser = Omit<
  User,
  'roleSlot' | 'passwordChangedAt' | 'sessionsRevokedAt'
>;

/**
 * What the JWT strategy attaches to a request: the signed-in user, plus
 * the one fact about *how* they signed in that a caller may need.
 *
 * Kept apart from SafeUser so that only routes deliberately typed for it
 * (today: /auth/me, and the impersonation guard) can see the actor — a
 * response that happens to echo a SafeUser can't leak it by accident.
 */
export interface AuthenticatedUser extends SafeUser {
  /**
   * The Owner who opened this session with "sign in as", or null for an
   * ordinary sign-in. Present so the dashboard can show a "you are
   * viewing as …" banner, and so an impersonated session can be refused
   * the right to impersonate again (see AuthService.impersonate).
   */
  impersonatedBy: string | null;
}

export function toSafeUser(user: User): SafeUser {
  return {
    id: user.id,
    restaurantId: user.restaurantId,
    email: user.email,
    name: user.name,
    role: user.role,
    emailVerifiedAt: user.emailVerifiedAt,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}
