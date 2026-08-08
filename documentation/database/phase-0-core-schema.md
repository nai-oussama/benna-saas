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
  `KITCHEN_STAFF`, `MANAGER`, `OWNER`, `SYSTEM_ADMIN`. Permissions per role
  are hardcoded in NestJS guards in Phase 1, not read from this schema.
- `restaurantId` is nullable at the DB level solely to accommodate
  `SYSTEM_ADMIN`, who manages all restaurants rather than belonging to one.
  For every other role it is required in practice — enforced by the
  service layer when a staff user is created, since Prisma has no way to
  express a conditional NOT NULL. Any endpoint creating a non-admin user
  without a `restaurantId` is a bug, not a valid state.
