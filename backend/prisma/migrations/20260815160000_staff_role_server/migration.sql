-- Adds the SERVER staff role (hall/waiting staff).
--
-- Alone in its own migration on purpose: Postgres refuses to let a new
-- enum label be *referenced* by the same transaction that added it, and
-- Prisma runs each migration in one transaction. Splitting the ADD VALUE
-- out means the next migration — which does need to name 'SERVER' — runs
-- in a transaction where the label is already committed.
ALTER TYPE "StaffRole" ADD VALUE 'SERVER';
