-- Lets a restaurant choose what its public listing is for: delivery, or
-- showcasing the menu only. NOT NULL with a DEFAULT false, so existing
-- rows are backfilled to "showcase only" — the status quo before this
-- column existed, and the safer default to opt into rather than out of.
ALTER TABLE "restaurants" ADD COLUMN     "deliveryEnabled" BOOLEAN NOT NULL DEFAULT false;
