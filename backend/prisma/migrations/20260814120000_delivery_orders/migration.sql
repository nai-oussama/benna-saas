-- Delivery orders: placed from the public listing with no QR scan, so
-- they have no table and no customer session. Both columns become
-- nullable and the customer's own contact details take their place.
--
-- Existing rows are all dine-in and keep their non-null tableId/session,
-- so the DEFAULT on "type" backfills them correctly with no data pass.
CREATE TYPE "OrderType" AS ENUM ('DINE_IN', 'DELIVERY');

ALTER TABLE "orders" ALTER COLUMN "tableId" DROP NOT NULL;
ALTER TABLE "orders" ALTER COLUMN "customerSessionId" DROP NOT NULL;

ALTER TABLE "orders" ADD COLUMN     "type" "OrderType" NOT NULL DEFAULT 'DINE_IN',
ADD COLUMN     "customerName" TEXT,
ADD COLUMN     "customerPhone" TEXT,
ADD COLUMN     "deliveryAddress" TEXT;
