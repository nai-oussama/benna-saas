-- Server-side staff logout.
--
-- Additive and nullable: every existing session stays valid until its
-- owner signs out, so deploying this evicts nobody. See the column
-- comment in schema.prisma and JwtStrategy.validate.
ALTER TABLE "users" ADD COLUMN "sessionsRevokedAt" TIMESTAMP(3);
