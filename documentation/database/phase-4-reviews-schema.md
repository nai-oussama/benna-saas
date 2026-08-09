# Phase 4 — Review Schema + Analytics Index Design

Approved design for the model added to `backend/prisma/schema.prisma`
during Phase 4 (Manager Dashboard, Reviews, Analytics). See
`PROJECT_REQUIREMENTS.md` for the requirements these trace back to.

## Review

- `@@unique(orderId)` caps a Review at one per Order — "customer can
  rate 1-5 stars ... after order completion" reads as one rating per
  dining experience, not per item.
- "After order completion" is read as `order.status === PAID`, not
  `SERVED` or any other status. `PAID` is the only status that
  represents a successfully completed visit (`CANCELLED` is the failure
  path); `ReviewsService.create` rejects with `409` otherwise. This is
  an interpretive decision — the requirements don't pin the exact status
  — chosen because it's the terminal "everything happened as expected"
  state in the transitions map.
- `customerSessionId` is denormalized from the owning `Order` at
  creation time (not derived via a join every time) purely so "does this
  session own this order/review" is a plain column check — same pattern
  as `CartItem`/`Order`'s own use of `customerSessionId`.
- No staff-side moderation/delete endpoint for MVP — not in requirements
  scope, and reviews are a low-volume, low-risk resource for a first
  release. Worth a fast-follow if abuse becomes a real concern.

## Order: `@@index([restaurantId, status, createdAt])`

Added to support the Manager Dashboard's date-windowed aggregate queries
(today's revenue, monthly revenue, best/worst sellers) efficiently —
all of them filter by `restaurantId` + `status = PAID` + a `createdAt`
range. Without this composite index those queries would need a full
per-restaurant table scan as order volume grows.

## Manager Dashboard metric definitions (not modeled in the schema, but
worth recording since the requirements list metric *names* without
defining their exact windows)

`PROJECT_REQUIREMENTS.md` lists "Today's revenue, Monthly revenue,
Orders count, Average order value, Best/worst selling items" without
specifying exact time windows or which order statuses count as
"revenue". `AnalyticsService` makes these concrete choices:

- Revenue (today and monthly) sums `Order.total` for orders with
  `status = PAID` only — an order isn't realized revenue until it's
  actually paid; `Pending`/`Accepted`/.../`Served` orders aren't revenue
  yet, and `Cancelled` orders never are.
- "Today" and "monthly" windows use UTC day/month boundaries against
  `Order.createdAt` (there's no `paidAt` timestamp, and no per-restaurant
  timezone field on `Restaurant` yet — `openingHours` is an opaque
  `Json` blob per the Phase 0 decision). For a same-session dine-in
  order this is an acceptable MVP approximation; a restaurant-timezone
  field is a reasonable post-MVP follow-up if UTC-boundary skew near
  midnight turns out to matter in practice.
- "Orders count" and "Average order value" are scoped to *today's* PAID
  orders (paired with today's revenue), not all-time or monthly — the
  requirements list them adjacent to "Today's revenue" in the same
  bullet group.
- Best/worst selling items are aggregated over the *current month*
  window (same as monthly revenue) rather than all-time, since a
  meaningful "best seller" signal needs a bounded, recent sample period.
  Grouped by `OrderItem.menuItemId`, summed by `quantity`, joined back to
  the *current* `MenuItem.name` for display (not the historical
  snapshotted name on `OrderItem`, which could be stale if the item was
  renamed since).
