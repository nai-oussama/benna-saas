# Phase 3 — Order, OrderItem Schema Design

Approved design for the two entities added to `backend/prisma/schema.prisma`
during Phase 3 (Orders, Kitchen Dashboard, Realtime Updates). See
`PROJECT_REQUIREMENTS.md` for the requirements these decisions trace back to.

## Order

- No client-submitted item list or total, ever. `OrdersService.createFromCart`
  builds an Order entirely from the customer's own `CartItem` rows — there
  is nothing about the order for a client to submit in the first place,
  which is the strongest possible reading of "the server always
  recalculates totals ... never trusts a client-submitted total".
- `customerSessionId` is a plain column, not a FK — there's no
  `CustomerSession` table (same reasoning as `CartItem`). Every
  customer-facing query filters on it, which is what makes "a session
  cannot fetch an order it didn't create" true.
- `table` relation is `onDelete: Restrict`. Combined with a new guard in
  `TablesService.remove()` (409 if the table has *any* order history, not
  just active orders), a table can never be deleted out from under its
  own historical orders.
- `total` is `Decimal @db.Decimal(10, 2)`, computed by summing
  `OrderItem.price * OrderItem.quantity` with `Prisma.Decimal` arithmetic
  — never native `+`/`*`. Same rationale as `MenuItem.price`.
- Table occupancy sync: on every order creation and status change,
  `OrdersService` recomputes `Table.status` from scratch — `OCCUPIED` if
  the table has at least one order with status not in `{PAID, CANCELLED}`,
  else `FREE`. This correctly handles multiple concurrent orders per
  table (e.g. two separate parties/checks), which a simple "set OCCUPIED
  on create, FREE on terminal" flag would get wrong.

## OrderItem

- Price Snapshotting (MVP requirement, not optional): `name` and `price`
  are copied from the `MenuItem` at order-creation time and never updated
  afterward, even if the menu item's price changes or it's later
  soft-deleted. This is why `MenuItem.price`/`.name` edits must never
  cascade to existing orders — the whole point of the snapshot.
- `menuItemId` is kept as a required FK (`onDelete: Restrict`) purely for
  traceability/analytics (Phase 4's "best selling items"), not for
  display — display always uses the snapshotted `name`/`price` columns
  on `OrderItem` itself, never a live join through `menuItem`. The
  Restrict should never actually fire in practice: MenuItems are only
  ever soft-deleted by application code, never hard-deleted.
- `notes` is copied from the originating `CartItem.notes` at order-creation
  time — kitchen staff need to see "no onions" on the order itself, not
  just in a cart that no longer exists once the order is placed (the cart
  is cleared as part of the same transaction).
