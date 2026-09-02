-- Supabase Auth cutover: retire this API's own credential storage.
--
-- STAGED, NOT YET APPLIED. Written during step 1 of the migration so the
-- shape of the cutover is reviewable, but deliberately not run until the
-- code that reads these columns is gone (step 2). Applying it early would
-- break the build in 12 files and leave the app untestable between steps.
--
-- Nothing here touches the `auth` schema. `prisma migrate dev` replays
-- migrations against a shadow database that has no `auth` schema, and
-- `npm run prisma:check` diffs against schema.prisma — so a foreign key
-- or trigger referencing auth.users would break both. The link between
-- auth.users.id and users.id is maintained by the application instead
-- (see AccountProvisioningService).

-- Passwords now live in auth.users.encrypted_password. Dropping this
-- column is the point of no return for the old login path: bcrypt hashes
-- are not recoverable and not portable into Supabase.
ALTER TABLE "users" DROP COLUMN "passwordHash";

-- Email verification and password-reset links are issued and redeemed by
-- Supabase now, so the single-use token table has nothing left to hold.
DROP TABLE "auth_tokens";

DROP TYPE "AuthTokenType";

-- Deliberately KEPT, and worth stating so the next reader doesn't remove
-- them as leftovers:
--
--   users.emailVerifiedAt     — EmailVerifiedGuard reads this column, not
--                               the token claim, so an account whose
--                               confirmation is revoked loses access on
--                               its next request rather than its next
--                               sign-in. Kept in step with
--                               auth.users.email_confirmed_at on login.
--   users.passwordChangedAt   — Supabase can revoke a refresh token but
--   users.sessionsRevokedAt     cannot revoke an access token already
--                               issued; it stays valid until its own exp.
--                               These two cutoffs are what close that
--                               window. See session-cutoff.ts.
