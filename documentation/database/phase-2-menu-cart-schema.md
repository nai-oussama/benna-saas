# Phase 2 — Category, MenuItem, CartItem Schema Design

Approved design for the three entities added to `backend/prisma/schema.prisma`
during Phase 2 (Categories, Menu, Cart). See `PROJECT_REQUIREMENTS.md` for
the requirements these decisions trace back to.

## Category

- `@@unique([restaurantId, name])` — two categories named "Drinks" for the
  same restaurant would just be confusing in a staff UI, same rationale
  as `Table.tableNumber`.
- `displayOrder` is a plain client-assigned integer. No dedicated reorder
  endpoint — a drag-and-drop UI just PATCHes each affected category's
  `displayOrder`. Not required to be contiguous or gap-free.
- No soft delete on Category itself. Deleting a category that still has
  active (non-soft-deleted) menu items is rejected by the service layer
  with a 409 — move or delete the items first.
- `MenuItem.category` is `onDelete: SetNull`, and `MenuItem.categoryId`
  is nullable to allow it. It was originally `Restrict`, described here
  as "the DB-level backstop for the same rule" — but it was never the
  same rule. The rule ignores soft-deleted items; `Restrict` blocks on
  every referencing row, soft-deleted included. A category whose items
  had all been retired therefore passed `CategoriesService.remove()`'s
  own check and then died on a raw foreign-key violation (P2003,
  surfacing as a 500), so it could never be deleted at all.
  `SetNull` makes the constraint match the rule: a retired item keeps
  existing — the whole point of soft-deleting it, so
  `OrderItem.menuItemId` stays resolvable for historical orders and
  best-seller analytics — and simply stops belonging to a category. The
  409 remains the real enforcement point, and fires before the database
  is reached. A `categoryId` of null therefore means one specific thing:
  "this item was retired, and its category was deleted afterwards".

## MenuItem

- `price` is `Decimal @db.Decimal(10, 2)`, not `Float`. Currency must
  never be subject to floating-point rounding error — not in display, and
  not in the Cart/Order totals computed by summing `quantity * price`
  across many rows. All total calculations use `Prisma.Decimal` arithmetic
  (`.times()`/`.plus()`), never native `*`/`+` on numbers derived from it.
- `deletedAt` (soft delete) is required, not optional polish: Phase 3
  `OrderItem`s snapshot an item's name/price at order time, so a
  since-removed item must still be resolvable by ID for historical order
  display. Staff-facing queries (list, get, update) filter `deletedAt: null`
  so a soft-deleted item behaves like "not found" for day-to-day staff use.
- `available` (boolean, in/out of stock) is a plain field on the general
  update DTO — no separate "toggle availability" endpoint. A staff UI just
  PATCHes `{ available: false }`.
- `imageUrl` is a plain string field, following the `Restaurant.logoUrl`
  precedent from Phase 0 — actual upload-to-Cloudinary integration is a
  frontend concern, out of scope for this backend slice.
- Item variants/modifiers (size, extras, spice level) are explicitly out
  of scope for MVP per "Deferred Post-MVP" — not modeled here.

## CartItem

- No separate `Cart` table. The cart *is* the set of `CartItem` rows for a
  given `customerSessionId` — the id embedded in the QR-scan session
  cookie (see `CustomerSessionService`), not the restaurant/table directly.
  This matches "Customer Session Model": stateless, no DB session table,
  the JWT cookie is the source of truth for who's asking.
- `restaurantId` is denormalized onto `CartItem` (not derived via a join
  through `menuItem`) purely so "does this item belong to my session's
  restaurant" is a plain column check when validating an add-to-cart call
  — defense against a customer passing a `menuItemId` copied from a
  different restaurant's page, which would otherwise silently succeed and
  show another tenant's item/price in this customer's cart.
- `@@unique([customerSessionId, menuItemId])` — adding an already-in-cart
  item again increases its quantity rather than creating a second row.
  `notes` belongs to that one line item and is overwritten by later adds,
  not appended.
- No price snapshot here — Cart always reflects the *current* live
  `MenuItem.price`. Snapshotting only happens at order creation (Phase 3),
  per "Price Snapshotting" — the cart is not yet a commitment.
