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

## Order service attribution (`servedById` / `servedAt`)

Added with the `SERVER` role. Both nullable: an order only earns them at
`SERVED`, and orders served before the column existed have nobody to
credit. `onDelete: SetNull`, because removing an employee must not erase
the record that the food went out.

The point of these columns is not reporting — it is that they make
double-serving *detectable*, and therefore refusable.

### Serving an order exactly once

Two servers pick up the same Ready ticket. Both read it; reads don't lock;
both pass the allowed-transitions check. With a plain
`update({ where: { id } })` both writes would land — two `SERVED` events,
the second `servedById` silently overwriting the first, and afterwards no
trace that the plate went out twice (or that each server assumed the other
had gone).

So the transition is a **compare-and-set** instead: the previously-read
status goes into the `WHERE` clause.

```ts
updateMany({ where: { id, restaurantId, status: order.status }, data: { ... } })
```

Postgres locks the row for the first writer; the second blocks, then
re-evaluates the `WHERE` against the now-committed row and matches nothing.
Exactly one caller gets `count = 1`. The loser gets `count = 0`, is told by
name who beat them, and emits no realtime event. `servedById`/`servedAt` are
set by that same statement, so attribution can never disagree with status.

The *sequential* version of the same mistake — a second server arriving well
after the first has finished — is caught earlier, ahead of the generic
transition rule, so it reports "already served by Amina" rather than the
unhelpful "cannot transition an order from SERVED to SERVED". That is the
commoner case in a real dining room, and the one a bare state machine
answers worst.

## ServerCall

The "call the server" buzzer: a diner asking for a person, for the reasons
an app can't handle — nothing on the menu appeals, the food came out wrong,
they want to pay in cash.

- Not tied to an `Order`, deliberately. The commonest reasons to want a
  server are the ones where there is no order yet, or where the existing
  order isn't what the conversation is about.
- `restaurantId`/`tableId` come from the signed QR-scan session, never from
  the request body, so no one can buzz a table they aren't sitting at.
  `customerSessionId` scopes "show me my call" the same way it scopes order
  status lookups.
- `openTableId` holds `tableId` while the call is `OPEN` and is set to NULL
  the instant it is acknowledged. With `@unique` on it, "at most one open
  call per table" becomes a database guarantee rather than a hopeful
  read-then-insert: a diner leaning on the button, or two phones at one
  table pressing together, collapse into the call that already exists.
  Acknowledged rows all hold NULL and so never collide — the same
  NULL-is-distinct mechanic as `User.roleSlot`.
- Acknowledging is the same compare-and-set as serving an order, for the
  same reason: two servers seeing the buzzer light up together must not both
  walk to table 6.
- `ACKNOWLEDGED` is terminal. A table needing the server again raises a new
  row, which keeps "how many times did table 4 need us tonight" answerable
  from the row count.
- `tableId` cascades on delete, unlike `Order.tableId`'s Restrict: a call is
  live-service ephemera, not financial history, so it has no claim to keep a
  table row alive.
