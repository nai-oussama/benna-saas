# Restaurant SaaS - Project Requirements
Version: 2.0

> **Changelog from v1.0**: Added Phase 0 (Foundations), clarified multi-tenant enforcement strategy, QR token security, customer session model, order status state machine, price snapshotting, and other MVP-critical decisions that were previously unspecified. No new feature scope was added beyond what's needed for a safe, correct first release — payments, RBAC frameworks, audit logging, and advanced menu customization remain explicitly out of scope for MVP (see "Deferred Post-MVP" section).

---

# Project Overview

Build a production-ready SaaS platform for restaurants.

Each restaurant has its own:

- Menu
- Tables
- Orders
- Employees
- Customers
- Dashboard

The application must be multi-tenant.

No restaurant can access another restaurant's data.

---

# Main Goal

A customer enters a restaurant.

They sit at a table.

They scan the QR code placed on that table.

The application automatically detects:

- Restaurant
- Table

The customer must NEVER choose the restaurant manually.

The QR code already identifies it.

Immediately after scanning, the customer sees ONLY the menu of that restaurant.

---

# User Roles

## Customer

Permissions:

- View menu
- Search menu
- Browse categories
- Add items to cart
- Remove items
- Change quantity
- Place order
- View order status
- Rate restaurant
- Call the server

No authentication required. Identified via a signed session (see **Customer Session Model** below).

---

## Kitchen Staff

Permissions:

- View incoming orders
- Accept order
- Start preparing
- Mark order as Ready

---

## Server

The waiting staff who work the floor, as opposed to the pass.

Permissions:

- View orders
- Answer table calls
- Mark order as Served
- Mark order as Paid

Cannot cancel an order (refusing an order is a management call), and cannot
drive any of the kitchen's transitions.

Unlike every other role, a restaurant may hold **many** Server accounts —
one per waiter, each signing in as themselves. Every other role is a single
shared login passed between whoever is on shift. This is not cosmetic: it is
what makes "who served this order" answerable, which is in turn what lets the
system refuse to serve the same order twice (see **Serving an order once**).

---

## Restaurant Manager

Permissions:

- Manage menu
- Manage categories
- Manage tables
- Generate QR Codes
- View orders
- Update order status
- Manage employees
- View analytics

---

## Restaurant Owner

Permissions:

Everything inside the restaurant.

Manage subscription.

---

## System Admin

Permissions:

Manage all restaurants.

Manage subscriptions.

Monitor platform.

---

## Role Enforcement (MVP)

A simple enum-based role field on the staff `User` record (`KITCHEN_STAFF`, `SERVER`, `MANAGER`, `OWNER`, `SYSTEM_ADMIN`), checked via NestJS route guards. No dynamic permission engine — permissions per role are hardcoded in guards, matching the lists above. This is sufficient for MVP; a configurable RBAC/ABAC system is deferred post-MVP.

### Accounts per role

One account per role per restaurant, **except `SERVER`**, which is uncapped.

Expressed in the database as a unique index on `(restaurantId, roleSlot)`,
where `roleSlot` mirrors `role` for the single-seat roles and is `NULL` for
servers — Postgres treats `NULL`s in a unique index as distinct, so any
number of them coexist. (The rule we want is a *partial* unique index;
Prisma cannot declare one, and a raw-SQL index would be dropped again by the
next `prisma migrate dev`. See `User.roleSlot` in `schema.prisma`.)

`SYSTEM_ADMIN` sits outside the cap by the same mechanism, via its `NULL`
`restaurantId`.

---

## Calling the server

A diner presses one button; the floor sees the table light up; one server
claims it and walks over. No reason codes and no message thread — the only
useful outcome is a person arriving at the table.

- Raised against the QR-scan session, so the table can never be forged.
- **At most one open call per table**, enforced by a unique index on
  `ServerCall.openTableId` (which holds the table id while open and `NULL`
  once answered). Repeat presses — a nervous second tap, two phones at the
  same table — return the existing call instead of creating another.
- Acknowledging is a compare-and-set on `status = OPEN`, so exactly one
  server can claim a call; the rest are told who took it.
- `ACKNOWLEDGED` is terminal. A table needing the server again raises a new
  call, which keeps "how many times did table 4 need us tonight" answerable.

---

## Serving an order once

Two servers picking up the same Ready ticket must not both carry it out.

The `Ready -> Served` transition is a **compare-and-set**: the update carries
the previously-read status in its `WHERE` clause, so Postgres — not the
application — decides the winner. Exactly one caller's update matches a row;
the loser is told who beat them, by name, and no event is emitted for it.
`Order.servedById` / `servedAt` are written by that same statement, so the
attribution can never disagree with the status.

Two distinct cases, both covered:

- **Simultaneous** — both servers read `READY` before either writes. The
  conditional update catches this.
- **Sequential** — the second server arrives after the first has finished.
  Caught up front, ahead of the generic transition rule, so the message names
  the colleague who already took it rather than reading
  "cannot transition an order from SERVED to SERVED".

---

# Functional Requirements

## Authentication

Restaurant staff authenticate using email/password.

Customers do not need an account.

---

## Multi-Tenant Isolation Strategy (MVP Decision)

Every resource belongs to exactly one restaurant, identified by `restaurantId`.

**Enforcement approach**: Application-layer enforcement, not database-layer (Postgres Row-Level Security is deferred post-MVP as a hardening step).

Concretely:

- A NestJS request-scoped interceptor/guard extracts the authenticated staff user's `restaurantId` (or the customer's QR-session `restaurantId`) and attaches it to the request context.
- All repository/service methods that touch tenant-scoped tables **must** accept and apply `restaurantId` as a mandatory filter — never optional.
- Code review checklist item: no Prisma query on a tenant-scoped model may omit a `restaurantId` (or table/order relation back to it) filter.
- **Mandatory automated tests**: a dedicated test suite that asserts cross-tenant access is impossible — e.g., "Manager A's valid JWT cannot fetch Restaurant B's orders/menu/tables even by guessing IDs." This is written in Phase 0 and re-run as new endpoints are added, not deferred to the end.

This is a known trade-off: RLS gives defense-in-depth against a bug in application code, whereas app-layer-only relies on discipline and tests. For an MVP this keeps the schema and migrations simple; RLS is the recommended next hardening step post-launch.

---

## Restaurant

Restaurant contains:

- Name
- Logo
- Address
- Phone
- Theme color
- Currency
- Opening hours

---

## Tables

Each restaurant has many tables.

Each table contains:

- Table Number
- QR Token
- Status (`Free` / `Occupied`) — set automatically based on whether the table has an active (non-terminal) order; not manually toggled in MVP.

Each QR Code must be unique.

### QR Token Security (MVP Decision)

- The QR token is a cryptographically random, non-sequential value (e.g., UUID v4 or equivalent), **not** a guessable sequential ID — prevents enumerating tables/restaurants by incrementing an ID.
- Regenerating a table's QR code invalidates the old token immediately (old token returns a "expired, please ask staff" response rather than silently failing).
- Full QR token expiry/rotation (e.g., auto-expiring nightly) is **not** required for MVP — a manager can manually regenerate a table's QR code if a leak is suspected. Automatic rotation is a post-MVP hardening item.

---

## QR Flow

Customer scans QR.

Backend identifies:

- Restaurant ID
- Table ID

A customer session is created (see below), then the app automatically opens the Restaurant Menu.

No restaurant selection screen.

---

## Customer Session Model (MVP Decision)

Customers are unauthenticated but still need a way to track their own cart and order status without seeing anyone else's.

- On QR scan, the backend issues a **signed, HttpOnly session cookie** scoped to that `restaurantId` + `tableId`, with a reasonable expiry (e.g., a few hours, covering a typical dining session).
- The cart is tied to this session (server-side or client-side keyed by session ID — implementation detail for Phase 2).
- **Order IDs are non-sequential (UUIDs)** — a customer viewing "their" order status must not be able to guess or increment into another customer's order.
- Order-status lookups are scoped to the session that created the order; a session cannot fetch an order it didn't create.

This is simpler and safer than a client-stored JWT (avoids XSS token theft) and works naturally with Next.js server-side rendering.

---

## Categories

Restaurant can create unlimited categories.

Example

- Pizza
- Burgers
- Drinks
- Desserts

Categories have display order.

---

## Menu Items

Each menu item contains

- Name
- Description
- Price
- Image
- Availability (boolean: in stock / out of stock for MVP — time-based availability windows are deferred post-MVP)
- Category

Item variants/modifiers (size, extras, spice level) are **out of scope for MVP** — noted as a likely fast-follow, but adding them now would meaningfully complicate the MenuItem/Cart/Order schema before the core flow is proven.

Menu items support **soft delete** (a `deletedAt` field, not a hard row delete) so that historical orders can still display the name/price of an item that was later removed from the menu.

---

## Cart

Customer can

- Add items
- Remove items
- Increase quantity
- Decrease quantity

Cart displays

- Total price
- Quantity
- Notes

---

## Orders

Order contains

- Restaurant
- Table
- Status
- Items (each storing a **price snapshot** — see below)
- Total
- Timestamp

### Price Snapshotting (MVP requirement)

Each `OrderItem` stores the item's name and price **at the time the order was placed**, copied from the MenuItem rather than referenced live. This is required, not optional — without it, editing a menu price later silently rewrites historical revenue reports, and a soft-deleted menu item would leave orders with no way to show what was ordered.

---

## Order Status

Statuses:

- Pending
- Accepted
- Preparing
- Ready
- Served
- Paid
- Cancelled

### Status Transition Rules (MVP Decision)

Order status is enforced via an explicit **allowed-transitions map** in the order service (a small lookup table, not a full state-machine library — kept intentionally lightweight):

```
Pending    → Accepted, Cancelled
Accepted   → Preparing, Cancelled
Preparing  → Ready, Cancelled
Ready      → Served
Served     → Paid
Paid       → (terminal)
Cancelled  → (terminal)
```

- Any transition not in this map is rejected by the API with a clear error — no skipping straight from `Pending` to `Served`, no moving backward.
- `Cancelled` is only permitted before `Ready` (once food is ready, cancellation requires manager override — flagged for Phase 3 detail, not a blocker for MVP scope).
- Role restrictions: Kitchen Staff can move `Pending → Accepted → Preparing → Ready`. Manager/Owner can additionally mark `Served`, `Paid`, and `Cancelled`.

Status changes must be reflected in real time.

---

## Kitchen Dashboard

Kitchen sees

- Pending orders
- Preparing orders
- Ready orders

Sorted by creation time.

---

## Manager Dashboard

Manager can see

- Today's revenue
- Monthly revenue
- Orders count
- Average order value
- Best selling items
- Worst selling items

---

## Reviews

Customer can rate

1-5 stars

Optional comment

After order completion.

Tied to the customer session that placed the order, so a review can only be left for an order that session actually created.

---

## Remote Ordering

Restaurant can optionally enable

- Take Away
- Delivery

Customers can order without scanning QR.

*(Full remote-ordering flow detail — e.g., how a customer session is established without a QR scan — is deferred to Phase 3/4 design, since it depends on the QR-based flow being proven first. Flagging here so it isn't forgotten, not expanding scope now.)*

---

## Realtime Updates (Scope Clarified)

Socket.IO is used for:

- **Kitchen Dashboard**: subscribes to a room scoped to its `restaurantId`; receives new/updated orders for that restaurant only.
- **Customer order status view**: subscribes to a room scoped to their specific `orderId` (derived from their session) — never a restaurant-wide feed.
- **Manager Dashboard**: MVP uses polling (e.g., refresh on interval or on navigation) rather than a live socket feed — live analytics push is a nice-to-have, not required for first release.

On reconnect, the client re-subscribes and re-fetches current state via REST rather than relying on any buffered socket history.

---

# Non Functional Requirements

- Responsive
- Mobile First
- Fast loading
- Secure
- Scalable
- Production Ready
- Multi Tenant

### Minimum Security Baseline for MVP

- Basic rate limiting on public, unauthenticated customer-facing endpoints (menu view, cart, order placement) to prevent trivial scraping/abuse — a lightweight NestJS rate-limiter (e.g., `@nestjs/throttler`), not a full WAF/gateway setup.
- DTO validation on every endpoint (already listed under Important Rules below — called out here because it's also a security control, not just a code-quality one).
- Order and price snapshot integrity (see above) prevents client-side price tampering — the server always recalculates totals from stored MenuItem prices at order-creation time, never trusts a client-submitted total.

---

# Multi-Tenant Rules

Every resource belongs to exactly one restaurant.

Every query must be filtered by Restaurant ID.

No cross restaurant access.

(See **Multi-Tenant Isolation Strategy** above for the concrete MVP enforcement approach and required tests.)

---

# Suggested Tech Stack

Frontend

- Next.js
- React
- TypeScript
- TailwindCSS
- shadcn/ui

Backend

- NestJS
- TypeScript

Database

- PostgreSQL

ORM

- Prisma

Authentication

- Clerk or Auth.js (staff only — customers use the signed session cookie described above, not this auth system)

Storage

- Cloudinary

Realtime

- Socket.IO

Deployment

- Frontend → Vercel
- Backend → Railway
- Database → PostgreSQL

---

# Expected Folder Structure

The project should be split into:

- frontend/
- backend/
- shared/
- documentation/

---

# Important Rules

- Use Clean Architecture.
- Use SOLID principles.
- Use feature-based architecture.
- Use reusable components.
- Use DTO validation.
- Use environment variables.
- No hardcoded values.
- Use proper error handling.
- Use TypeScript everywhere.
- Follow REST API best practices.
- Write clean, maintainable code.

---

# Deferred Post-MVP (Explicitly Out of Scope for First Release)

Listed here so these are acknowledged decisions, not accidental omissions:

- Postgres Row-Level Security (defense-in-depth beyond app-layer tenant isolation)
- QR token auto-expiry/rotation (manual regeneration is sufficient for MVP)
- Menu item variants/modifiers (size, extras, spice level)
- Time-based menu item availability windows
- Configurable RBAC/ABAC permission system (hardcoded per-role guards are sufficient for MVP)
- Audit logging of staff actions
- Full remote ordering (Take Away/Delivery) session flow — flagged as a fast-follow
- Live-socket Manager Dashboard analytics (polling is sufficient for MVP)
- Payments and Subscriptions — Phase 5 as originally scoped; MVP orders reach "Paid" status via staff manually marking it (cash/in-person), not an online payment integration

---

# DO NOT IMPLEMENT EVERYTHING AT ONCE

Implement the project in phases. Always finish one phase completely before starting the next.

## Phase 0 — Foundations *(new in v2.0)*

- Finalize/confirm the MVP decisions documented above (tenant isolation strategy, QR token design, customer session model, order status transitions)
- Set up monorepo structure: `frontend/`, `backend/`, `shared/`, `documentation/`
- Initialize NestJS backend: feature-module skeleton, Prisma, Postgres connection, env config, global error-handling middleware
- Initialize Next.js frontend: TypeScript, TailwindCSS, shadcn/ui
- Write core Prisma schema: Restaurant, Table, User (staff), Role — with `restaurantId` scoping built into the schema from the start
- Write the automated tenant-isolation test suite (baseline — expanded as later phases add endpoints)

## Phase 1 — Authentication, Database, Restaurant, Tables, QR

- Staff email/password authentication
- Restaurant CRUD
- Table CRUD, including QR token generation (random, non-sequential) and regeneration
- QR scan endpoint → establishes customer session, resolves Restaurant + Table

## Phase 2 — Categories, Menu, Cart

- Category CRUD with display order
- Menu item CRUD, including soft delete and availability toggle
- Cart (session-scoped)

## Phase 3 — Orders, Kitchen Dashboard, Realtime Updates

- Order placement with server-side price snapshotting and total recalculation
- Order status transitions enforced via the allowed-transitions map
- Kitchen Dashboard (Pending/Preparing/Ready, sorted by creation time)
- Socket.IO: restaurant-scoped kitchen room, order-scoped customer room

## Phase 4 — Manager Dashboard, Reviews, Analytics

- Manager Dashboard: today's/monthly revenue, order count, average order value, best/worst sellers
- Reviews (1–5 stars + optional comment, tied to the originating customer session)

## Phase 5 — Payments, Subscription, Deployment

- Online payment integration (design deferred until this phase, per Deferred Post-MVP)
- Subscription plans and enforcement
- Production deployment (Vercel / Railway / Postgres)

---

# Languages (English / العربية / Français)

Three languages, chosen for where the product operates: Arabic and French
are both read daily in Algeria, and English is the platform's default.

## Scope

Translated: the **customer app** (QR scan, menu, cart, orders, order
status, reviews, call-the-server) and the **public listing** (landing
page, restaurant browser, restaurant profile, delivery ordering).

Not translated, deliberately:

- **The staff dashboard.** It is pinned to English and LTR by a nested
  provider in `app/staff/layout.tsx`, so an owner who browsed the public
  site in Arabic doesn't sign in to a right-to-left English dashboard.
- **Menu content** — dish names, descriptions, restaurant names. That is
  restaurant-authored data in one language, and translating it would mean
  per-language columns plus triple data entry for every restaurant. The
  *interface* translates; "Chorba" stays "Chorba".
- **Page `metadata`.** Read by crawlers and link unfurlers, which never
  send the language cookie, so a translated title would just disagree
  with whatever the next request renders.

## How the language is chosen

1. The `locale` cookie, if the visitor has used the switcher.
2. Otherwise `Accept-Language`, matched on the language subtag — `fr-CA`
   and `ar-MA` both resolve, since there is exactly one French and one
   Arabic.
3. Otherwise English.

Resolved **server-side, in the root layout**, so `<html lang>` and
`<html dir>` are correct on the first paint. This opts the app into
dynamic rendering, which is the deliberate trade: an Arabic reader
watching a left-to-right English page repaint itself right-to-left after
hydration is far worse than losing static prerendering on routes that
already fetch their content client-side.

## Dictionaries

`lib/i18n/dictionaries/{en,ar,fr}.ts`. English defines the `Dictionary`
type; the other two are annotated with it, so a missing or misnamed key
is a build error rather than a blank space a diner discovers.

Phrases that vary take **arguments** rather than `{count}` placeholders.
This is not stylistic: Arabic counts in singular, dual, 3–10 and 11+
forms, and each language pluralises in its own file under its own rules
(see `plural()` in `ar.ts`). No templating scheme would produce the right
Arabic from the English string.

## Right-to-left

Arabic sets `dir="rtl"` on the document. Layout uses CSS **logical**
properties throughout (`ps-`/`pe-`, `ms-`/`me-`, `start-`/`end-`,
`text-start`) rather than physical ones, so nothing needs a mirrored
stylesheet. Two exceptions are intentional:

- `left-1/2` paired with `-translate-x-1/2` is a *centering* idiom, not a
  direction, and stays physical (dialogs).
- Direction-implying icons (arrows, chevrons) carry `rtl:rotate-180`, and
  phone numbers and order references are marked `dir="ltr"` so they don't
  get reordered inside Arabic text.

Dates, currency and distances follow the chosen language via
`useFormatters()` — translating the words while leaving "DZD 1,250.50"
and "Aug 15, 2026" in place would leave untranslated exactly the half a
diner reads most.
