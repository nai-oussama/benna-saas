-- Everything the SERVER role needs beyond the enum label itself:
--   1. many server accounts per restaurant (every other role stays capped at one)
--   2. "who served this order, and when" on orders
--   3. the table-call buzzer customers press to ask for a server

-- ---------------------------------------------------------------------
-- 1. Many servers per restaurant
-- ---------------------------------------------------------------------
-- The cap we actually want is partial — unique per restaurant for every
-- role EXCEPT server — and Prisma cannot declare a partial unique index
-- (a raw-SQL one would be re-dropped by the next `prisma migrate dev`,
-- which diffs the shadow database against schema.prisma). So the rule
-- moves into a column: "roleSlot" mirrors "role" for the single-seat
-- roles and is NULL for servers, and Postgres treats NULLs as distinct
-- in a unique index. Same mechanic that already leaves SYSTEM_ADMIN
-- unlimited via its NULL "restaurantId".
DROP INDEX "users_restaurantId_role_key";

ALTER TABLE "users" ADD COLUMN "roleSlot" "StaffRole";

-- Every account that exists predates the SERVER role, so each one is
-- single-seat and keeps its slot. The WHERE is belt-and-braces for a
-- database where this migration is applied out of order.
UPDATE "users" SET "roleSlot" = "role" WHERE "role" <> 'SERVER';

CREATE UNIQUE INDEX "users_restaurantId_roleSlot_key" ON "users"("restaurantId", "roleSlot");

-- ---------------------------------------------------------------------
-- 2. Service attribution on orders
-- ---------------------------------------------------------------------
-- Both nullable: an order only gets these once it reaches Served, and
-- orders served before this migration have nobody to credit. ON DELETE
-- SET NULL because sacking a waiter must not erase the fact that the
-- food went out.
ALTER TABLE "orders" ADD COLUMN     "servedById" TEXT,
ADD COLUMN     "servedAt" TIMESTAMP(3);

ALTER TABLE "orders" ADD CONSTRAINT "orders_servedById_fkey" FOREIGN KEY ("servedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ---------------------------------------------------------------------
-- 3. Table calls
-- ---------------------------------------------------------------------
CREATE TYPE "ServerCallStatus" AS ENUM ('OPEN', 'ACKNOWLEDGED');

CREATE TABLE "server_calls" (
    "id" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "tableId" TEXT NOT NULL,
    "customerSessionId" TEXT NOT NULL,
    "status" "ServerCallStatus" NOT NULL DEFAULT 'OPEN',
    "openTableId" TEXT,
    "acknowledgedById" TEXT,
    "acknowledgedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "server_calls_pkey" PRIMARY KEY ("id")
);

-- "At most one OPEN call per table", enforced by the database rather
-- than by a read-then-insert that two phones at the same table could
-- both pass. "openTableId" carries the table id only while the call is
-- open and is nulled on acknowledgement, so acknowledged calls all hold
-- NULL here and never collide.
CREATE UNIQUE INDEX "server_calls_openTableId_key" ON "server_calls"("openTableId");

-- The Service board's query: open calls for one restaurant, oldest first.
CREATE INDEX "server_calls_restaurantId_status_createdAt_idx" ON "server_calls"("restaurantId", "status", "createdAt");
CREATE INDEX "server_calls_tableId_idx" ON "server_calls"("tableId");
CREATE INDEX "server_calls_customerSessionId_idx" ON "server_calls"("customerSessionId");

ALTER TABLE "server_calls" ADD CONSTRAINT "server_calls_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "restaurants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "server_calls" ADD CONSTRAINT "server_calls_tableId_fkey" FOREIGN KEY ("tableId") REFERENCES "tables"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "server_calls" ADD CONSTRAINT "server_calls_acknowledgedById_fkey" FOREIGN KEY ("acknowledgedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
