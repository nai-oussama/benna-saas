-- Let a soft-deleted menu item outlive its category.
--
-- The approved Phase 2 design rejects deleting a category that still has
-- **active** menu items, and is silent about soft-deleted ones —
-- CategoriesService.remove() implements exactly that, counting only rows
-- with deletedAt IS NULL. But the backing foreign key was ON DELETE
-- RESTRICT, which blocks on *every* referencing row, soft-deleted
-- included. So a category whose items had all been retired passed the
-- service's own check and then died on a raw foreign-key violation
-- (P2003, surfacing to staff as a 500). It could never be deleted.
--
-- SET NULL makes the constraint match the rule. A retired item keeps
-- existing — which is the entire point of soft-deleting it, so
-- OrderItem.menuItemId stays resolvable for historical orders and
-- best-seller analytics — and simply stops belonging to a category.
-- "Not while it still has active items" is enforced where it always
-- really was: in the service, which 409s before reaching the database.

-- Nullable is a precondition for SET NULL. Every existing row keeps its
-- category; nothing is backfilled, because a NULL here means the
-- specific, later event of "category deleted after this item was
-- retired", not "category unknown".
ALTER TABLE "menu_items" ALTER COLUMN "categoryId" DROP NOT NULL;

ALTER TABLE "menu_items" DROP CONSTRAINT "menu_items_categoryId_fkey";

ALTER TABLE "menu_items" ADD CONSTRAINT "menu_items_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;
