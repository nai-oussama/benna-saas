-- Email verification and password reset for staff accounts.
--
--   1. two timestamps on "users": when the address was proved reachable,
--      and when the password was last replaced
--   2. "auth_tokens": the single-use, expiring links mailed out for both

-- ---------------------------------------------------------------------
-- 1. Verification / password-change timestamps
-- ---------------------------------------------------------------------
-- Both nullable, and both left NULL for existing rows on purpose:
--
--   "emailVerifiedAt" NULL means unverified, which only produces a banner
--   in the dashboard — sign-in is unaffected — so backfilling accounts
--   that predate verification would be claiming something we never
--   checked, and not backfilling costs them nothing but a nag.
--
--   "passwordChangedAt" NULL means "never changed since creation", which
--   is what keeps every JWT already in circulation valid through this
--   deploy instead of signing the whole staff out mid-shift.
ALTER TABLE "users" ADD COLUMN     "emailVerifiedAt" TIMESTAMP(3),
ADD COLUMN     "passwordChangedAt" TIMESTAMP(3);

-- ---------------------------------------------------------------------
-- 2. Emailed single-use links
-- ---------------------------------------------------------------------
CREATE TYPE "AuthTokenType" AS ENUM ('EMAIL_VERIFICATION', 'PASSWORD_RESET');

-- "tokenHash" holds a SHA-256 digest, never the token that was mailed —
-- see the model comment in schema.prisma. Rows survive being used so a
-- second click on the same link can be told apart from a forged one.
CREATE TABLE "auth_tokens" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "type" "AuthTokenType" NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "auth_tokens_pkey" PRIMARY KEY ("id")
);

-- Unique because the digest is how a presented token is looked up: two
-- rows sharing one would make "which account does this link open?"
-- ambiguous. (32 random bytes never actually collide; this is the
-- database refusing to let a bug pretend otherwise.)
CREATE UNIQUE INDEX "auth_tokens_tokenHash_key" ON "auth_tokens"("tokenHash");

-- "this user's outstanding links of this type", which issuing a new link
-- and consuming one both need.
CREATE INDEX "auth_tokens_userId_type_idx" ON "auth_tokens"("userId", "type");

ALTER TABLE "auth_tokens" ADD CONSTRAINT "auth_tokens_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
