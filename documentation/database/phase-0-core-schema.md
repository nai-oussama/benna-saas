# Phase 0 — Core Schema Design

Approved design for the three entities modeled in `backend/prisma/schema.prisma`
during Phase 0 (Foundations). See `PROJECT_REQUIREMENTS.md` at the repo root
for the full requirements these decisions trace back to.

## Restaurant

The tenant root. Every other tenant-scoped model carries a mandatory
`restaurantId` back to this table (enforced at the application layer — see
"Multi-Tenant Isolation Strategy").

Fields map directly to the "Restaurant contains" list in the requirements:
name, logo, address, phone, theme color, currency, opening hours.
`openingHours` is stored as `Json` rather than modeled as separate rows —
there's no requirement yet to query "restaurants open at time X", so a
structured-but-opaque blob is the simplest thing that works.

## Table

- `qrToken` is a UUID v4 (`@default(uuid())`), globally unique, never
  sequential — see "QR Token Security". Regeneration is just overwriting
  this column with a new UUID; the old value stops resolving immediately
  because lookups are by exact token match.
- `status` (`FREE` / `OCCUPIED`) is written by the order lifecycle in
  Phase 3 (a table becomes `OCCUPIED` when it gets an active order, `FREE`
  when that order reaches a terminal state), never set directly by a staff
  mutation. No API endpoint should accept `status` as client input.
- `(restaurantId, tableNumber)` is unique — table numbers are only unique
  per-restaurant, not globally.

## User (staff)

- Customers are never represented here — they're unauthenticated and
  identified only by the signed session cookie (see "Customer Session
  Model"). This table is staff-only.
- `role` is the flat `StaffRole` enum from "Role Enforcement (MVP)":
  `KITCHEN_STAFF`, `SERVER`, `MANAGER`, `OWNER`, `SYSTEM_ADMIN`. Permissions
  per role are hardcoded in NestJS guards in Phase 1, not read from this
  schema.
- `restaurantId` is nullable at the DB level solely to accommodate
  `SYSTEM_ADMIN`, who manages all restaurants rather than belonging to one.
  For every other role it is required in practice — enforced by the
  service layer when a staff user is created, since Prisma has no way to
  express a conditional NOT NULL. Any endpoint creating a non-admin user
  without a `restaurantId` is a bug, not a valid state.
- `(restaurantId, roleSlot)` is unique: a restaurant has exactly one Owner,
  one Manager and one Kitchen Staff account, each a shared login for
  whoever is on shift. Creating a second account for a filled role is a
  409; freeing the role means deleting the account holding it.
- `roleSlot` is not a second source of truth for `role` — it is the column
  that unique index keys on, derived from `role` on every write by
  `roleSlotFor()` (`src/users/staff-roles.ts`) and stripped from every API
  response (see `SafeUser`). It mirrors `role` for the single-seat roles
  and is NULL for `SERVER`.

  That NULL is the whole mechanism: a restaurant employs a whole floor of
  servers and each must sign in as themselves (otherwise `Order.servedById`
  identifies nobody and the double-serve guard has nothing to report), so
  servers have to sit outside the cap. Postgres treats NULLs in a unique
  index as distinct from one another, so any number of them coexist.

  The rule as stated is really a *partial* unique index — "unique per
  restaurant except for servers". Prisma cannot declare one, and an index
  created in raw SQL alone would be dropped again by the next
  `prisma migrate dev` (migrate diffs the shadow database against
  `schema.prisma`). Nulling the slot gets the same guarantee through a
  mechanism Prisma can see.
- `SYSTEM_ADMIN` rows are exempt by the same trick on the other column —
  their `restaurantId` is NULL, since they manage every restaurant rather
  than one.
