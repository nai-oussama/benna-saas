-- Public restaurant discovery: profile copy shown on the customer-facing
-- listing, plus the coordinates "nearest" sorts on. Every column is
-- nullable, so existing rows stay valid with no backfill.
ALTER TABLE "restaurants" ADD COLUMN     "description" TEXT,
ADD COLUMN     "cuisine" TEXT,
ADD COLUMN     "coverImageUrl" TEXT,
ADD COLUMN     "latitude" DOUBLE PRECISION,
ADD COLUMN     "longitude" DOUBLE PRECISION;
