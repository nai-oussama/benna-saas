# Restaurant SaaS — Backend

Multi-tenant restaurant ordering platform API, built with NestJS, Prisma, and
PostgreSQL.

> **Status**: All four MVP phases complete — staff auth, Restaurant/Table
> CRUD, QR scan → customer session, Category/Menu CRUD, customer
> menu-browsing + cart, Orders + Kitchen Dashboard + Socket.IO realtime
> updates, and now the Manager Dashboard + Reviews. Payments/Subscriptions
> (Phase 5) are not implemented yet — see [Project Status](#project-status)
> below.

---

## Tech Stack

| Layer | Choice |
|---|---|
| Framework | NestJS 11 (TypeScript) |
| ORM | Prisma |
| Database | PostgreSQL 16 |
| Containerization | Docker / Docker Compose |
| Validation | class-validator / class-transformer, Joi (env) |
| Security | Helmet, global exception filter, DTO whitelisting |

---

## Prerequisites

- Node.js 22+
- npm 10+
- Docker & Docker Compose (for local Postgres, or the full containerized stack)

---

## Getting Started

### 1. Install dependencies

```bash
npm install
```

This automatically runs `prisma generate` via the `postinstall` script,
which generates the Prisma Client based on `prisma/schema.prisma`. This
step requires network access to Prisma's binary distribution host — if
you're behind a restrictive firewall/proxy and it fails, see
[Troubleshooting](#troubleshooting).

### 2. Configure environment variables

```bash
cp .env.example .env
```

Edit `.env` as needed. Defaults are pre-wired to match
`docker-compose.dev.yml`, so local development works out of the box
without edits.

### 3. Start PostgreSQL

For the common day-to-day workflow — API running natively with hot
reload, only the database in Docker:

```bash
docker compose -f docker-compose.dev.yml up -d
```

### 4. Run database migrations

```bash
npm run prisma:migrate:dev
```

Creates and applies migrations for the current schema (`Restaurant`,
`Table`, `User` from Phase 0; `Category`, `MenuItem`, `CartItem` from
Phase 2; `Order`, `OrderItem` from Phase 3; `Review` from Phase 4).

> **Prisma 7 note**: the connection URL is no longer set in
> `prisma/schema.prisma` — the CLI (`migrate`, `studio`, `db pull`) reads
> `DATABASE_URL` from `prisma.config.ts`, while `PrismaClient` at runtime
> takes it via an explicit `@prisma/adapter-pg` driver adapter (see
> `src/database/prisma.service.ts`). Both ultimately read the same
> `DATABASE_URL` env var — this only affects how the URL gets plumbed in.

### 5. Seed staff accounts

```bash
npm run prisma:seed
```

Registration (`POST /auth/register`) creates a restaurant with its Owner,
and employees are provisioned from there — but a dev database needs an
account of every role, including a `SYSTEM_ADMIN`, without clicking
through any of that. Creates a demo restaurant plus an `OWNER`,
`MANAGER`, `KITCHEN_STAFF`, and a restaurant-less `SYSTEM_ADMIN`, along
with the extra restaurants the public listing needs to look like a
listing. Idempotent; prints each account's email/password to the console.
Override the owner's credentials via
`SEED_OWNER_EMAIL`/`SEED_OWNER_PASSWORD` in `.env`.

### 6. Start the API

```bash
npm run start:dev
```

The API will be available at `http://localhost:3000`, with the health
check at `http://localhost:3000/health`.

---

## Running the Full Stack in Docker

To run both the API and PostgreSQL in containers (closer to a
production-like setup):

```bash
docker compose up -d --build
```

This builds the API image from the multi-stage `Dockerfile` and starts
it alongside Postgres, networked together. Useful for verifying the
production build locally before deploying.

To stop and remove containers:

```bash
docker compose down
```

Add `-v` to also remove the Postgres data volume (destructive — wipes
the local database).

---

## Available Scripts

| Command | Description |
|---|---|
| `npm run start:dev` | Start the API in watch mode (hot reload) |
| `npm run start:debug` | Start with the Node debugger attached |
| `npm run build` | Compile TypeScript to `dist/` |
| `npm run start:prod` | Run the compiled build (`dist/main.js`) |
| `npm run lint` | Lint and auto-fix `src/` and `test/` |
| `npm run format` | Format with Prettier |
| `npm run test` | Run unit tests |
| `npm run test:e2e` | Run end-to-end tests |
| `npm run test:cov` | Run tests with coverage report |
| `npm run prisma:generate` | Regenerate the Prisma Client |
| `npm run prisma:migrate:dev` | Create and apply a new migration (dev) |
| `npm run prisma:migrate:deploy` | Apply pending migrations (production/CI) |
| `npm run prisma:studio` | Open Prisma Studio (visual DB browser) |
| `npm run prisma:seed` | Seed demo restaurant + staff accounts (local/dev) |

---

## Project Structure

```
src/
├── auth/                     Staff email/password authentication
│   ├── strategies/jwt.strategy.ts  Verifies the Bearer token, re-checks the
│   │                                user still exists on every request, and
│   │                                refuses tokens predating a password change
│   ├── dto/                  login, register, verify-email, resend-verification,
│   │                          forgot-password, reset-password, set-staff-password
│   ├── auth.controller.ts    POST /auth/login, /register, /verify-email,
│   │                          /resend-verification, /forgot-password,
│   │                          /reset-password (all public), GET /auth/me
│   ├── auth.service.ts       validateUser() / login() / register(),
│   │                          verification + reset flows, impersonate().
│   │                          login() is where an unverified account is
│   │                          refused a token at all
│   ├── auth-tokens.service.ts  Issues/redeems the emailed single-use links.
│   │                            Stores only a SHA-256 digest; consumption is
│   │                            a conditional UPDATE, so a double-clicked
│   │                            link is spent exactly once
│   ├── staff-credentials.controller.ts  An Owner's authority over the other
│   │                            accounts in their restaurant — mail a reset
│   │                            link, set a password, "sign in as"
│   └── auth.module.ts
├── mail/                     Transactional email over Resend
│   ├── mail.service.ts       Never throws; logs the message (link included)
│   │                          when RESEND_API_KEY is unset
│   ├── templates/action-email.ts  The one shape sent: explanation + button,
│   │                               as HTML and plain text, values escaped
│   └── mail.module.ts
├── users/                    Staff accounts: auth lookups + employee mgmt
│   ├── dto/create-staff-user.dto.ts  Role allow-list: MANAGER/KITCHEN_STAFF
│   ├── users.controller.ts   /restaurants/:restaurantId/staff[/...]
│   ├── users.service.ts      Lookups for AuthModule, staff create/remove,
│   │                          password/verification writes, and the
│   │                          tenant+Owner pair registration makes
│   └── safe-user.ts          SafeUser type — User minus passwordHash
├── restaurants/               Restaurant CRUD (the tenant root itself)
│   ├── dto/                    Create/UpdateRestaurantDto
│   ├── restaurants.controller.ts  Role + tenant-scoping rules — see below
│   ├── restaurants.service.ts
│   └── restaurants.module.ts
├── tables/                    Table CRUD, nested under a restaurant
│   ├── dto/                    Create/UpdateTableDto (tableNumber only —
│   │                            status/qrToken are never client-settable)
│   ├── tables.controller.ts    /restaurants/:restaurantId/tables[/...]
│   ├── tables.service.ts       Double-scoped {id, restaurantId} lookups,
│   │                           duplicate tableNumber -> 409 not 500
│   └── tables.module.ts
├── customer-session/          Signs/verifies the QR-scan session token
│   └── customer-session.service.ts  Separate secret from staff JWT_SECRET;
│                                     also owns the session cookie's name
│                                     and options (httpOnly/secure/sameSite)
├── qr/                        Public QR-scan endpoint (no staff auth)
│   ├── qr.controller.ts        POST /qr/:qrToken/scan
│   └── qr.service.ts           Resolves Table+Restaurant by qrToken,
│                               signs a fresh per-scan session
├── uploads/                   Image uploads (logos, covers, item photos)
│   ├── uploads.controller.ts   POST /uploads/image (multipart, staff-only)
│   └── uploads.service.ts      Validates by file signature, not by the
│                               client's Content-Type; generates the
│                               filename; writes to UPLOAD_DIR
├── categories/                Category CRUD, nested under a restaurant
│   ├── dto/                    Create/UpdateCategoryDto
│   ├── categories.controller.ts  /restaurants/:restaurantId/categories[/...]
│   └── categories.service.ts   Duplicate name -> 409; delete blocked (409)
│                               while active menu items still reference it
├── menu-items/                 Staff-facing MenuItem CRUD
│   ├── dto/                    Create/UpdateMenuItemDto (no deletedAt —
│   │                            soft delete only via the DELETE endpoint)
│   ├── menu-items.controller.ts  /restaurants/:restaurantId/menu-items[/...]
│   └── menu-items.service.ts   Soft delete, availability toggle via PATCH,
│                               categoryId re-validated against restaurantId
├── menu/                       Customer-facing menu browsing (read-only)
│   ├── menu.controller.ts      GET /menu — CustomerSessionGuard, not JWT
│   └── menu.service.ts         Available+non-deleted items only, grouped
│                               by category, optional ?search=
├── cart/                       Customer-facing cart
│   ├── dto/                    Add/UpdateCartItemDto
│   ├── cart.controller.ts      GET/POST /cart, PATCH/DELETE /cart/items/:id
│   └── cart.service.ts         Session-scoped; Decimal-safe totals; upserts
│                               on (session, menuItem) to dedupe re-adds
├── orders/                     Order placement + status transitions
│   ├── dto/update-order-status.dto.ts
│   ├── orders.controller.ts    Staff: /restaurants/:restaurantId/orders[/...]
│   ├── customer-orders.controller.ts  Customer: /orders (CustomerSessionGuard)
│   └── orders.service.ts       createFromCart, allowed-transitions map +
│                               Kitchen Staff target-status restriction,
│                               table-occupancy resync, realtime emits
├── realtime/                   Socket.IO gateway (Kitchen Dashboard +
│   │                            customer order-status push)
│   ├── realtime.gateway.ts     kitchen:subscribe (staff JWT), order:subscribe
│   │                           (customer session cookie), emitOrderCreated/
│   │                           emitOrderUpdated for OrdersService to call
│   └── realtime.module.ts
├── reviews/                    Reviews, nested under the order they're for
│   ├── dto/create-review.dto.ts
│   ├── customer-reviews.controller.ts  /orders/:orderId/review
│   │                                    (CustomerSessionGuard)
│   ├── reviews.controller.ts   Staff: /restaurants/:restaurantId/reviews
│   └── reviews.service.ts      Requires order.status = Paid; one review
│                               per order (@@unique(orderId) -> 409 on dup)
├── analytics/                  Manager Dashboard
│   ├── analytics.controller.ts  GET .../analytics/dashboard
│   │                             (MANAGER/OWNER/SYSTEM_ADMIN only)
│   └── analytics.service.ts    Today's/monthly revenue, orders count,
│                               average order value, best/worst sellers —
│                               see "Manager Dashboard" for exact windows
├── common/                   Cross-cutting concerns shared by all modules
│   ├── decorators/            Public(), AllowUnverified(), Roles(),
│   │                          CurrentUser(), CurrentCustomerSession()
│   ├── exceptions/             EmailNotVerifiedException — the tagged 403
│   │                           the sign-in screen branches on
│   ├── filters/                AllExceptionsFilter — global error handling
│   ├── guards/                 JwtAuthGuard, EmailVerifiedGuard, RolesGuard
│   │                           (all three global, staff);
│   │                           CustomerSessionGuard (local, customer-facing)
│   ├── interceptors/           TransformInterceptor — response envelope
│   └── utils/
│       ├── password.util.ts    bcryptjs hash/compare
│       └── tenant.util.ts      assertTenantAccess() — the shared tenant-
│                               isolation check every feature module reuses
├── config/                   Environment configuration + validation
│   ├── configuration.ts     Typed config factory (single source of truth)
│   └── env.validation.ts    Joi schema — fails fast on invalid/missing env vars
├── database/                 Prisma integration
│   ├── prisma.module.ts     Global module exporting PrismaService
│   └── prisma.service.ts    PrismaClient wrapper with Nest lifecycle hooks
├── health/                   Health check endpoint (/health, @Public(),
│   │                          version-neutral — see API Conventions)
│   ├── health.controller.ts
│   ├── health.module.ts
│   └── prisma.health.ts     Custom indicator: verifies real DB connectivity
├── app.module.ts             Root module — wires config, database, guards
└── main.ts                   Bootstrap: security, CORS, validation, versioning

prisma/
├── schema.prisma             Restaurant, Table, User (Phase 0) + Category,
│                             MenuItem, CartItem (Phase 2) + Order,
│                             OrderItem (Phase 3) + Review (Phase 4) —
│                             further models added one entity at a time,
│                             as each is approved
└── seed.ts                   Bootstraps demo restaurant + staff accounts
                               (no self-service signup exists — see below)

prisma.config.ts               Prisma 7 CLI config (migrate/studio/seed)

test/
├── tenant-isolation.e2e-spec.ts  Baseline cross-tenant isolation suite
├── restaurants.e2e-spec.ts       HTTP-level cross-tenant isolation for
│                                 Restaurant CRUD (extends the baseline)
├── tables.e2e-spec.ts            Same, plus role coverage (Manager vs.
│                                 Kitchen Staff) for Table CRUD
├── qr.e2e-spec.ts                QR scan: cookie issuance, session decode,
│                                 old-token-invalidated-on-regenerate
├── categories.e2e-spec.ts        Same tenant/role pattern for Category
│                                 CRUD, plus the "409 while items exist" rule
├── menu-items.e2e-spec.ts        Same for MenuItem CRUD, plus soft-delete
│                                 and availability-toggle behavior
├── customer-menu-cart.e2e-spec.ts  Full customer flow: scan -> browse
│                                    menu -> cart; cross-restaurant and
│                                    cross-session isolation
├── orders.e2e-spec.ts            Full order lifecycle: place -> kitchen
│                                 queue -> role-gated status transitions ->
│                                 customer status view -> table freed
├── realtime.e2e-spec.ts          Live Socket.IO test (real listening port
│                                 + socket.io-client): kitchen/order room
│                                 delivery and subscribe-time auth rejection
├── reviews.e2e-spec.ts           Reject-before-Paid, session ownership,
│                                 duplicate rejection, staff listing
├── analytics.e2e-spec.ts         Role restriction (Kitchen Staff forbidden),
│                                 tenant isolation, revenue/count/best-seller
│                                 correctness against seeded paid orders
├── auth-email-verification.e2e-spec.ts  Sign-up mail, redeeming the link,
│                                 expiry/single-use, resend, and the gate:
│                                 login refused and every protected route
│                                 403 until the address is confirmed
├── auth-registration.e2e-spec.ts  Registration as an attack surface —
│                                 duplicate addresses answered identically
│                                 (status, body, and mail sent), and the
│                                 hourly rate limit
├── auth-password-reset.e2e-spec.ts  forgot -> emailed link -> reset;
│                                 non-disclosure of unknown addresses, and
│                                 eviction of sessions on the old password
├── staff-credentials.e2e-spec.ts  An Owner mailing a reset link or setting
│                                 a staff password, plus the full
│                                 who-may-touch-whom matrix
├── staff-impersonation.e2e-spec.ts  "Sign in as": the borrowed session
│                                 carries the target's role and no more,
│                                 can't chain, can't cross a tenant
├── jest-e2e.js                   Jest config, as .js rather than .json so
│                                 its notes can be real comments instead of
│                                 `_comment_` keys Jest rejects as unknown
│                                 options (six warnings per run)
└── utils/
    ├── load-env.ts               setupFiles hook: loads .env before any
    │                             spec module body runs — specs build their
    │                             Prisma client at module scope and pg
    │                             captures the connection string eagerly
    ├── prisma-client.ts          createTestPrismaClient(): the one place
    │                             the driver adapter is constructed
    ├── mailbox.ts                TestMailbox — always swapped in for
    │                             MailService, and the only way to observe
    │                             a token (the DB stores only its digest)
    ├── response.ts               Typed readers for supertest bodies
    ├── test-app.ts               Shared e2e bootstrap (mirrors main.ts)
    └── tenant-fixtures.ts        Two-tenant seed/teardown, real login
                                  creds, seedAdditionalUser() for
                                  multi-role-per-tenant test scenarios
```

The e2e suite runs against a **real** Postgres (`maxWorkers: 1`, shared
database) and requires `DATABASE_URL` plus applied migrations; email is
the one thing stubbed. Several suites are deliberately sequential — a
lifecycle test sets up what the next one asserts — so `--randomize` is
not meaningful here.

Further business modules will each get their own folder under `src/`
following the same pattern as `restaurants/`/`tables/`/`orders/`: a
module, controller, service, DTOs, and (where relevant) role/tenant
checks — added incrementally, one at a time, per the phased plan.

---

## API Conventions

- **Base path**: `/api/v1/...` (API is versioned from the start via URI
  versioning). `/health` is excluded from both the prefix and versioning
  (`version: VERSION_NEUTRAL` on `HealthController`) so infrastructure
  probes always hit the literal `/health` path — prefix-exclusion alone
  is *not* sufficient once a `defaultVersion` is configured, since Nest
  still applies the version segment to routes lacking an explicit
  version and only skips the prefix, not the version, for excluded ones.
- **Success responses** are wrapped in a consistent envelope:
  ```json
  { "success": true, "data": { ... }, "timestamp": "2026-08-07T12:00:00.000Z" }
  ```
- **Error responses** follow a consistent shape regardless of where the
  error originated:
  ```json
  {
    "statusCode": 400,
    "message": "Validation failed",
    "error": "Bad Request",
    "path": "/api/v1/...",
    "timestamp": "2026-08-07T12:00:00.000Z"
  }
  ```
  Unexpected/internal errors are logged in full server-side but never
  leak stack traces or internals to the client.

---

## Authentication

Staff (Kitchen Staff / Manager / Owner / System Admin) authenticate with
email + password. Customers never get an account — see "Customer Session
Model" in `PROJECT_REQUIREMENTS.md`.

- `POST /api/v1/auth/login` — `{ email, password }` → `{ accessToken, user }`.
  Same generic "Invalid email or password" error whether the email doesn't
  exist or the password is wrong, so the endpoint can't be used to enumerate
  staff accounts.
- `GET /api/v1/auth/me` — returns the caller's own profile; a quick way to
  confirm a token is valid.
- Every other route requires `Authorization: Bearer <token>` **by default**
  — auth is deny-by-default globally (`JwtAuthGuard` is registered as an
  `APP_GUARD`), not opt-in per route. Use `@Public()` on a route to allow
  unauthenticated access (used by `/auth/login`, `/health`,
  `POST /qr/:qrToken/scan`, and the customer-facing `/menu` and `/cart`
  endpoints — the latter two authenticate via the customer session
  cookie instead, via `CustomerSessionGuard`, a completely separate
  mechanism from this staff JWT; see "QR Scan & Customer Session").
- An authenticated route additionally requires a **confirmed email
  address** (`EmailVerifiedGuard`, also global) — `403` with
  `error: "EmailNotVerified"` otherwise. `@AllowUnverified()` is the only
  opt-out, and `GET /auth/me` is its only user. See "Email verification"
  below for why the check is duplicated at login.
- `@Roles(StaffRole.MANAGER, StaffRole.OWNER)` on top of that restricts a
  route to specific roles (`RolesGuard`, also global) — the hardcoded
  per-role check described in "Role Enforcement (MVP)", not a dynamic
  permission engine.
- The three run in that order (`AppModule`, after `ThrottlerGuard`):
  authenticated, then verified, then authorized. Verification before
  roles is deliberate — an unconfirmed account should be told to check
  its inbox, not that its role is insufficient.
- MVP is a single JWT access token (`JWT_EXPIRES_IN`, default 12h — a
  staff shift) with no refresh-token flow; kept deliberately simple. The
  JWT payload carries `sub` (user id), `restaurantId`, and `role` — the
  same `restaurantId` every future tenant-scoped query must filter by.
- Every request re-verifies the user still exists in the DB
  (`JwtStrategy.validate`), not just that the token's signature is valid —
  so a deleted/deactivated staff account loses access immediately rather
  than waiting for its token to expire.
- `POST /api/v1/auth/register` — `{ restaurantName, currency?, name, email,
  password }` → `202` `{ email, verificationRequired: true }`.
  Self-service signup: creates the restaurant **and** its first `OWNER`
  in one transaction (a half-applied signup would leave either an Owner
  who can't manage anything or a restaurant nobody can reach). The new
  Owner is **unverified and holds no session** — see "Email verification"
  below.
  - **A duplicate email is not an error.** The response is byte-identical
    to a fresh signup, because this is the one write a stranger can
    reach and a `409` would make it a user-enumeration oracle. The
    address is mailed either way — the verification link for a new
    account, a "you already have one" notice (carrying no token) for an
    existing one — so that delivery isn't the tell either. Only whoever
    can read that inbox learns which case it was.
  - Throttled far tighter than login (5/hour per IP): it's
    unauthenticated, it writes rows, and it burns a bcrypt round per
    call. The hash is computed before the insert is attempted so both
    branches cost the same, keeping response *timing* uninformative too.
  - `npm run prisma:seed` still bootstraps accounts for local
    development (see step 5 above); seeded users are pre-verified,
    without which nobody could log into the demo data.
- Every account after that comes from **Staff Accounts** below — the
  restaurant's own employee management.

### Email verification & password reset

Both flows are single-use, expiring links mailed by `MailModule` (Resend
— see "Transactional Email" below). The raw token exists only in the
email; `auth_tokens` stores nothing but its SHA-256 digest, so a database
dump yields nothing presentable back to the API.

| Endpoint | Auth | Notes |
|---|---|---|
| `POST /api/v1/auth/verify-email` | Public | `{ token }` → the updated `SafeUser`. Redeems the sign-up email's link. Public because the browser that opens the email frequently isn't the one holding a session. Throttled 10/min. |
| `POST /api/v1/auth/resend-verification` | Public | `{ email }` → **always** `202`, whether the address has no account, has an unverified one, or is already verified. Public by necessity: an unverified account has no session to authenticate with, which is the state it's trying to escape. Carries forgot-password's defences for the same reasons — throttled 3/hour. |
| `POST /api/v1/auth/forgot-password` | Public | `{ email }` → **always** `202`, whether or not the address has an account. Never `404`: the status code is part of the non-disclosure. Throttled 3/hour — it makes us send mail to an address the caller picked. |
| `POST /api/v1/auth/reset-password` | Public | `{ token, password }` → `{ accessToken, user }`. Signs the account straight in; someone who just proved they hold the mailbox shouldn't retype the password they set two seconds ago. Also marks the address verified — clicking an emailed link is the same proof verification asks for. Throttled 10/min. |

- Verification links last **24 hours**, reset links **1 hour** and one
  use. Issuing a new link of either type retires the account's
  outstanding ones, so a stale email can't outlive the reissue.
- An unverified address blocks **everything**. Verification is a hard
  gate on self-service sign-up, enforced in two independent places:
  `AuthService.login` mints no JWT for an unverified account (403,
  `error: "EmailNotVerified"`), and the global `EmailVerifiedGuard`
  refuses any token that reaches a protected route anyway. Only
  `GET /auth/me` opts out, via `@AllowUnverified()`, so a stuck client
  can read back *why* it's stuck.
- **Staff accounts created by an Owner are verified on creation** and
  skip the gate entirely. The gate exists to stop a stranger conjuring a
  tenant out of an address they don't own; an authenticated Owner
  vouching for an employee is not that. It also avoids stranding the
  single Manager / Kitchen Staff logins, which are frequently pointed at
  a shared or placeholder mailbox and whose password the Owner sets by
  hand — no email is ever sent to them, so a gate would leave them dead
  on arrival.
- Deliverability is the standing risk this design accepts. An operator
  with no `RESEND_API_KEY` or an unverified sending domain will lock new
  restaurants out on their first day — which is why the no-key fallback
  logs the link verbatim (see "Transactional Email") and why
  resend-verification is public and cheap to reach.
- Changing a password stamps `User.passwordChangedAt`, and
  `JwtStrategy.validate` refuses any token issued before it. Without
  that, a reset would evict nobody: whoever was signed in with the old
  password — usually the exact person the reset is aimed at — would carry
  on for the remaining 12 hours of their token.

---

## Transactional Email

`MailModule` wraps [Resend](https://resend.com). Two rules govern it:

- **Sending never throws.** Every method resolves to a `boolean`. Signing
  up must not fail because a provider had a bad minute, and
  forgot-password must answer identically for a known and an unknown
  address — which only holds if a send failure is silent too.
- **No API key is a supported configuration.** Without `RESEND_API_KEY`,
  every message is logged instead — link included — so verification and
  password reset are fully testable in local dev with no Resend account,
  and a revoked production key degrades to "links must be read out of the
  logs" rather than to a broken signup form.

```
RESEND_API_KEY=       # unset in dev; messages are logged with their links
MAIL_FROM=Benna <onboarding@resend.dev>   # domain must be verified in Resend
APP_URL=http://localhost:3001             # the FRONTEND origin — links open a page
```

Messages share one renderer (`templates/action-email.ts`): a short
explanation and a single button, sent as both `text/html` and
`text/plain`, with the button URL repeated as copyable text. Every
interpolated value (a staff member's name) is HTML-escaped — the platform
sends these in its own voice, so a name containing markup must not become
markup.

---

## Image Uploads

Logos, cover photos and menu-item pictures can be uploaded as files
instead of pasted in as links — both work, and both end up as the same
thing: a URL in `Restaurant.logoUrl` / `Restaurant.coverImageUrl` /
`MenuItem.imageUrl`.

`POST /api/v1/uploads/image` — `multipart/form-data`, one file under the
field name `file`. Manager/Owner/Admin only (the same roles that may edit
the menu and the profile; Kitchen Staff have no reason to be able to put
a file on our origin). Returns `{ url, fileName, bytes }`.

- **Accepted by content, not by claim.** PNG, JPEG and WebP, detected
  from the file's leading bytes. The `Content-Type` header is
  client-controlled and says nothing about what's in the buffer — a
  script uploaded as `photo.png` is rejected on its bytes.
- **Filenames are generated** (`<uuid>.<ext>`), never derived from the
  client's — that string is the usual way a path traversal or a double
  extension gets in.
- 5 MB limit (`UPLOAD_MAX_BYTES`), held in memory while the signature is
  checked, so a rejected file is never written anywhere.
- Throttled to 30/minute per IP.

Files are written to `UPLOAD_DIR` (default `./uploads`, gitignored,
created on first write) and served at `/uploads/<file>` — **outside** the
versioned API prefix on purpose: these URLs are stored in the database,
and a stored URL must not break the day the API moves to `/v2`.

`helmet`'s `crossOriginResourcePolicy` is relaxed to `cross-origin` in
`main.ts` so the frontend (a different port/host) can render these in an
`<img>`; JSON routes are still governed by CORS.

Returned URLs echo the host the upload came from, so localhost and a LAN
IP both work in dev. Set `PUBLIC_BASE_URL` in production to pin them to
the public origin. Note that image URL fields validate with `@IsImageUrl()`
rather than a bare `@IsUrl()` — the default rejects `http://localhost:...`
for having no TLD, which would make uploading a logo work and then saving
it fail.

**This is local-disk storage**, which is the right size of solution for a
single instance and nothing more: it does not survive a container rebuild,
and two instances would each see only their own uploads. Moving to
S3/R2/GCS means reimplementing one method — `UploadsService.store()`.

---

## Staff Accounts

Employee management for a single restaurant's hall staff — the "Manage
employees" permission in `PROJECT_REQUIREMENTS.md`. Nested under the
owning restaurant like Tables: `/api/v1/restaurants/:restaurantId/staff`.

Only `MANAGER` and `KITCHEN_STAFF` accounts are reachable here. Owners
come from registration and System Admins are provisioned out-of-band, so
neither can be created *or deleted* through this route — otherwise "add an
employee" would double as a privilege-escalation path.

| Endpoint | Roles | Notes |
|---|---|---|
| `GET .../staff` | `MANAGER`, `OWNER`, `SYSTEM_ADMIN` | Lists the restaurant's staff as `SafeUser`s (never `passwordHash`). Kitchen Staff have no access at all — they can't enumerate colleagues. |
| `POST .../staff` | `MANAGER`, `OWNER`, `SYSTEM_ADMIN` | `{ email, password, name, role }`, `role` limited to `MANAGER`/`KITCHEN_STAFF` by the DTO's allow-list (anything else → `400`). A `MANAGER` may only create `KITCHEN_STAFF` (→ `403`), so the role can't self-propagate. Duplicate email → `409`. |
| `DELETE .../staff/:id` | `MANAGER`, `OWNER`, `SYSTEM_ADMIN` | Same role authority as create, checked against the target's *stored* role. Deleting your own account → `400`. A staff id from another restaurant is a `404`, indistinguishable from a missing one. |

`SYSTEM_ADMIN` is exempt from `assertTenantAccess` as everywhere else, so
it can administer any restaurant's staff — that's what makes this page
usable from the admin account, which has no `restaurantId` of its own.

### Owner access to staff accounts

Three more routes on the same path, served by `StaffCredentialsController`
in `AuthModule` rather than by `UsersController` — everything they do
needs `AuthService`, and `AuthModule` already imports `UsersModule`, so
the other arrangement would make the two modules circular.

| Endpoint | Roles | Notes |
|---|---|---|
| `POST .../staff/:id/password-reset-email` | `MANAGER`, `OWNER`, `SYSTEM_ADMIN` | `202` → `{ email, emailed }`. Mails the employee a reset link naming the Owner who sent it, so they can tell it from an attacker's. `emailed: false` means the link exists but wasn't posted (no API key, or the provider refused) — safe to disclose here, unlike on the public route, because the caller is already looking at the account. Throttled 20/hour. |
| `PATCH .../staff/:id/password` | `MANAGER`, `OWNER`, `SYSTEM_ADMIN` | `{ password }` → the updated `SafeUser`. Sets it outright — the in-person case, and the only option when the address on the account is wrong or mistyped. Signs out whoever held the old password, and retires any reset link already in an inbox. |
| `POST .../staff/:id/impersonate` | `OWNER`, `SYSTEM_ADMIN` | `200` → `{ accessToken, user }`. "Sign in as": a token for that account without its password. Manager and Kitchen Staff are single shared logins an Owner may not have the password to; this is how they see what those roles see. |

Who may act on whom is `UsersService.assertCanManageRole` — the same rule
that governs creating and deleting these accounts. Owners reach Managers,
Servers and Kitchen Staff; Managers reach only the floor roles; **nobody**
reaches an `OWNER` or `SYSTEM_ADMIN` row this way, so an Owner who has
lost their own password uses the public forgot-password route like anyone
else. A staff id from another restaurant is a `404`.

Impersonation specifics:

- The token carries the **target's** role, so it grants the target's
  permissions and no more — an Owner impersonating a Server genuinely
  loses the Owner-only pages for its duration.
- It expires in **1 hour**, not the 12-hour shift default. An Owner opens
  one to look, not to work a service in it.
- The actor's id rides along as an `act` claim (RFC 8693's name for
  exactly this), surfaced as `impersonatedBy` on `GET /auth/me`. The
  dashboard keeps a banner on screen the whole time, and
  `AuthService.impersonate` refuses to chain — an already-borrowed
  session can't borrow again, which would make `act` a lie about who is
  really acting.
- Impersonation is deliberately **not** available to `MANAGER`: a Manager
  may restore a Server's access, but being seen to act as a named
  employee is a different power from resetting their password.

---

## Restaurants

Restaurant is the tenant root, not a child resource — so "tenant scoping"
here means the `:id` in the URL must equal the caller's own
`restaurantId` (checked via `assertTenantAccess`, which throws 404 rather
than 403 on a mismatch — see Multi-Tenancy Note below).

| Endpoint | Roles | Notes |
|---|---|---|
| `POST /api/v1/restaurants` | `SYSTEM_ADMIN` | Onboards a new tenant. Owner accounts don't exist until a restaurant does, so only the platform admin creates one. |
| `GET /api/v1/restaurants` | `SYSTEM_ADMIN` | Platform-wide list; no non-admin equivalent (staff only ever have one restaurant). |
| `GET /api/v1/restaurants/:id` | any authenticated staff | Own restaurant only, unless `SYSTEM_ADMIN`. |
| `PATCH /api/v1/restaurants/:id` | `SYSTEM_ADMIN`, `OWNER` | Own restaurant only for `OWNER`. Manager's permission list in `PROJECT_REQUIREMENTS.md` doesn't include editing restaurant-level settings. |
| `DELETE /api/v1/restaurants/:id` | `SYSTEM_ADMIN` | Hard delete; cascades to the restaurant's tables/users (`onDelete: Cascade` in the schema). No confirmation step at the API layer — a future admin UI should add one. |

| `PATCH /api/v1/restaurants/:id/delivery` | `MANAGER`, `SYSTEM_ADMIN`, `OWNER` | `{ deliveryEnabled }` and nothing else. Its own route because of who may call it: whether the restaurant is taking delivery orders right now is a shift-level call a Manager has to be able to make, and widening `PATCH /restaurants/:id` to Managers would hand them the currency and theme colour with it. |

`deliveryEnabled` (default `false`) is the restaurant's own answer to what
its public listing is for: `true` advertises delivery to browsers, opts it
into the `?delivery=true` filter on `GET /discover/restaurants`, and is
what makes the delivery-order endpoint below work at all; `false` lists it
as showcase-only — menu, photos and ratings browsable, no delivery
promised. Never inferred from anything else, and never reset by re-running
the seed.

---

## Delivery Orders

`POST /api/v1/discover/restaurants/:restaurantId/delivery-orders` —
`@Public()`, no token, no session cookie, no QR scan. A visitor who liked
what they saw on the public listing orders without walking in.

```jsonc
{
  "items": [{ "menuItemId": "…", "quantity": 2, "notes": "no onions" }],
  "customerName": "…",
  "customerPhone": "…",
  "deliveryAddress": "…"
}
```

- **Only ids and quantities are trusted.** Names and prices are read from
  the menu server-side at creation, the same price-snapshotting discipline
  as the dine-in path — a price in the request body has nothing to attach
  to, and `forbidNonWhitelisted` 400s it outright.
- **`deliveryEnabled` is re-checked server-side** (409 if off). A
  restaurant that never opted in must not be orderable just because
  someone kept the URL.
- **Items must be available, non-deleted, and on that restaurant's menu.**
  All three are one query, and the 409 says only that something isn't
  orderable — whether a given UUID exists on some other restaurant's menu
  isn't a stranger's business.
- **Repeated items are merged** into one line before creation, so the same
  dish added twice prints as one kitchen ticket, not two.
- Throttled to 10/minute per IP, the same budget as the dine-in order
  endpoint (see the controller for why not tighter).

The resulting `Order` has `type: DELIVERY`, a null `tableId` and a null
`customerSessionId` — there was no table and no scan — and carries
`customerName`/`customerPhone`/`deliveryAddress` instead. It lands in the
kitchen queue and on the orders board through the same realtime event as
any other order, and moves through the same status transitions;
`syncTableOccupancy` is skipped, since there is no table to mark occupied.

**There is deliberately no public GET.** The row holds a customer's name,
phone and home address, and a bare UUID in a URL is not an authentication
mechanism worth putting those behind. Reading a delivery order back
requires a staff token like any other order.

---

## Tables

Unlike Restaurant, Table is a genuine child resource, nested under its
owning restaurant: `/api/v1/restaurants/:restaurantId/tables[/...]`. Every
lookup filters by `{ id, restaurantId }` together in one query
(`TablesService.findOneOrThrow`) — not "fetch by id, then check
restaurantId after" — so even a bug in the controller-level
`assertTenantAccess` check couldn't leak another tenant's table.

| Endpoint | Roles | Notes |
|---|---|---|
| `POST .../tables` | `MANAGER`, `OWNER`, `SYSTEM_ADMIN` | Creates a table with an auto-generated `qrToken` (UUID v4) and `status: FREE`. Duplicate `tableNumber` within the same restaurant → `409`, not a raw `500` (`@@unique([restaurantId, tableNumber])` in the schema). |
| `GET .../tables` / `.../tables/:id` | any authenticated staff | Read-only for Kitchen Staff too — they'll need table data for the Kitchen Dashboard in Phase 3. |
| `PATCH .../tables/:id` | `MANAGER`, `OWNER`, `SYSTEM_ADMIN` | `tableNumber` only. `status` is never client-settable — `OrdersService` derives it from order state (see Orders below). |
| `DELETE .../tables/:id` | `MANAGER`, `OWNER`, `SYSTEM_ADMIN` | `409` if the table has **any** order history at all, not just active orders — a table must remain a valid, permanent reference for its historical orders (`onDelete: Restrict` on `Order.table` is the DB-level backstop). |
| `POST .../tables/:id/regenerate-qr` | `MANAGER`, `OWNER`, `SYSTEM_ADMIN` | Replaces `qrToken` outright — the old value stops resolving immediately since lookups are by exact match (see "QR Token Security"). No rotation history is kept. |

"QR token generation" here means generating/rotating the underlying
security token (a UUID v4). Rendering it as an actual scannable QR-code
*image* is a frontend concern — the frontend builds a URL like
`https://app.example.com/t/:qrToken`, renders that as a QR image, and
calls the scan endpoint below once a customer's camera opens it.

---

## QR Scan & Customer Session

The customer-facing half of "QR Flow" — scanning a table's code resolves
Restaurant + Table with **no restaurant-selection screen** and **no staff
auth involved**. See "Customer Session Model" in `PROJECT_REQUIREMENTS.md`
for the full rationale.

- `POST /api/v1/qr/:qrToken/scan` — `@Public()`. Looks up the table by
  exact `qrToken` match, then:
  - Sets an HttpOnly session cookie (`customer_session`) whose value is a
    JWT signed with **`CUSTOMER_SESSION_SECRET`** — a secret deliberately
    separate from staff `JWT_SECRET`, since staff and anonymous customers
    are different trust boundaries that should be rotatable independently.
  - Returns `{ restaurant: {...}, table: {...} }` in the JSON body. The
    token itself is never in the body — only in the HttpOnly cookie,
    unreadable from JS (mitigates XSS token theft, per the doc's stated
    rationale for cookies over a client-stored JWT).
  - A token that never existed and one that was rotated away by
    `regenerate-qr` fail **identically** — both a plain 404 with "This QR
    code is no longer valid. Please ask staff for a new one." A lookup by
    exact match can't tell the two apart, which is the point: nothing
    about the response should confirm an old token used to be valid.
- The cookie payload is `{ sessionId, restaurantId, tableId }`.
  `sessionId` is a fresh UUID **per scan** — not derived from
  restaurant/table — so two customers at the same table get independent
  sessions. The cart and orders key off this `sessionId`, not off
  `restaurantId`/`tableId` directly.
- Cookie flags: `httpOnly: true` always; `secure`/`sameSite` depend on
  `NODE_ENV`. Production uses `secure: true, sameSite: 'none'` — required
  for the frontend/backend-on-different-domains topology in "Suggested
  Tech Stack" (Vercel + Railway), since browsers only honor `SameSite=None`
  alongside `Secure`. Local dev over plain HTTP uses `secure: false,
  sameSite: 'lax'`, since a `Secure` cookie would silently never be set
  over HTTP.
- Expiry: `CUSTOMER_SESSION_TTL_SECONDS` (default 14400 = 4h — "a
  reasonable expiry ... covering a typical dining session"), used as both
  the JWT `expiresIn` and the cookie `maxAge`.
- The cookie is read back by `CustomerSessionGuard` (see "Customer Menu
  & Cart" below), which every `/menu`, `/cart`, and `/orders` route
  requires.

---

## Categories

Staff-facing, nested under the owning restaurant — same tenant-scoping
pattern as Tables (`{ id, restaurantId }` filtered together, 404 not 403
on mismatch).

| Endpoint | Roles | Notes |
|---|---|---|
| `POST .../categories` | `MANAGER`, `OWNER`, `SYSTEM_ADMIN` | Omit `displayOrder` to append at the end of the restaurant's current list. Duplicate `name` → `409`. |
| `GET .../categories` / `.../categories/:id` | any authenticated staff | Shows every category regardless of contents — unlike the customer-facing menu view, which hides empty ones. |
| `PATCH .../categories/:id` | `MANAGER`, `OWNER`, `SYSTEM_ADMIN` | `name` and/or `displayOrder`. No dedicated reorder endpoint — a drag-and-drop UI just PATCHes each affected category. |
| `DELETE .../categories/:id` | `MANAGER`, `OWNER`, `SYSTEM_ADMIN` | `409` if the category still has active (non-soft-deleted) menu items — move or delete them first. `onDelete: Restrict` in the schema is the DB-level backstop. |

---

## Menu Items (staff)

Staff-facing CRUD, nested under the owning restaurant. The customer-facing
browsing view is separate — see "Customer Menu & Cart" below.

| Endpoint | Roles | Notes |
|---|---|---|
| `POST .../menu-items` | `MANAGER`, `OWNER`, `SYSTEM_ADMIN` | `categoryId` is re-validated to belong to the same restaurant (404 if not — a category ID copied from elsewhere must fail like a nonexistent one). `price` is a JSON number, stored as `Decimal(10,2)`. |
| `GET .../menu-items` / `.../menu-items/:id` | any authenticated staff | Excludes soft-deleted items — they behave like "not found" for staff use even though the row survives in the DB. |
| `PATCH .../menu-items/:id` | `MANAGER`, `OWNER`, `SYSTEM_ADMIN` | Includes the **availability toggle** — no separate endpoint, just `{ available: false }`. Changing `categoryId` is re-validated the same way as create. |
| `DELETE .../menu-items/:id` | `MANAGER`, `OWNER`, `SYSTEM_ADMIN` | **Soft delete** (`deletedAt`), never a hard delete — Phase 3 `OrderItem`s need to resolve a since-removed item's name/price for historical order display. |

Item variants/modifiers (size, extras, spice level) and image *upload*
are both out of scope for this backend slice — `imageUrl` is a plain
string field (same precedent as `Restaurant.logoUrl`); actual
Cloudinary integration is a frontend concern.

---

## Customer Menu & Cart

The customer-facing counterpart to Categories/Menu Items — "View menu,
Search menu, Browse categories, Add items to cart, Remove items,
Increase/decrease quantity" from the Customer permission list. Both
controllers are `@Public()` (bypassing the staff `JwtAuthGuard`) and
protected instead by **`CustomerSessionGuard`**, applied locally, which
reads/verifies the `customer_session` cookie and attaches the payload as
`request.customerSession` (pulled via `@CurrentCustomerSession()`). A
request with no valid session cookie gets a `401` — the same generic
message whether the cookie is missing, malformed, tampered with, or
merely expired.

**`GET /api/v1/menu`** — categories (in `displayOrder`) with their
available, non-deleted items, scoped to the session's own restaurant.
Categories with no matching items are hidden entirely. Optional
`?search=` does a case-insensitive substring match on item name/description.

**Cart** (`/api/v1/cart`) — no separate "Cart" resource; the cart *is*
the set of `CartItem` rows for the session's `sessionId`:

| Endpoint | Notes |
|---|---|
| `GET /cart` | Returns `{ items, totalPrice, itemCount }`. Prices are always **live** `MenuItem.price` — snapshotting only happens at order creation, the cart is not yet a commitment. Every total is computed with `Prisma.Decimal` arithmetic (`.times()`/`.plus()`), never native `+`/`*`, to avoid floating-point currency errors. An item that's since gone unavailable or been removed from the menu stays in the response with `available: false` rather than silently vanishing — order placement (below) is what actually rejects on that. |
| `POST /cart/items` | `{ menuItemId, quantity?, notes? }`. The `menuItemId` is validated to belong to the session's own restaurant (404 if not — mirrors the same non-disclosure principle as staff tenant-scoping) and to be currently available (`409` if not). Adding an item already in the cart **increments** its quantity (`@@unique([customerSessionId, menuItemId])`) rather than duplicating the line; omitting `notes` on a re-add preserves the existing notes instead of blanking them. |
| `PATCH /cart/items/:id` | `{ quantity?, notes? }` — sets an absolute value (unlike POST's increment). Only affects the caller's own session's item (`404` for another session's item, mirroring tenant-scoping but keyed by `sessionId`). |
| `DELETE /cart/items/:id` | Removes the line entirely. |

---

## Orders

An order is built **entirely** from the customer's own cart — there is no
client-submitted item list or total, anywhere. This is the strongest
possible reading of "the server always recalculates totals ... never
trusts a client-submitted total" (`PROJECT_REQUIREMENTS.md`'s Minimum
Security Baseline): there's nothing about the order for a client to
submit in the first place.

**Customer-facing** (`/api/v1/orders`, `@Public()` + `CustomerSessionGuard`,
same as Menu/Cart):

| Endpoint | Notes |
|---|---|
| `POST /orders` | Converts the session's current cart into an Order, in one DB transaction: validates the cart isn't empty (`400`) and every item is still available/not soft-deleted (`409`, names listed in the message), computes `total` with `Prisma.Decimal` arithmetic, snapshots each item's `name`/`price`/`quantity`/`notes` onto its own `OrderItem` row, clears the cart, and resyncs the table's `OCCUPIED`/`FREE` status. Emits `order:created` to the restaurant's kitchen room (see Realtime below). |
| `GET /orders` | Every order the calling session has placed. |
| `GET /orders/:id` | Scoped to `customerSessionId` — "a session cannot fetch an order it didn't create" — `404` for another session's order, not `403`, same non-disclosure principle as staff tenant-scoping. |

**Staff-facing** (`/api/v1/restaurants/:restaurantId/orders`, nested +
tenant-scoped like Tables/Categories/MenuItems):

| Endpoint | Roles | Notes |
|---|---|---|
| `GET .../orders` | any authenticated staff | Optional `?status=` (comma-separated, e.g. `?status=PENDING,ACCEPTED`) — `400` for an unrecognized value. Most recent first. |
| `GET .../orders/kitchen` | any authenticated staff | See Kitchen Dashboard below. Registered before `:id` in the controller so Nest doesn't try to parse `"kitchen"` as a UUID. |
| `GET .../orders/:id` | any authenticated staff | |
| `PATCH .../orders/:id/status` | `KITCHEN_STAFF`, `MANAGER`, `OWNER`, `SYSTEM_ADMIN` | See Status Transitions below — the route itself allows all these roles; `OrdersService` enforces *which target statuses* each role may set, since that depends on the order's current status too, not just the caller's role. |

### Status Transitions

Enforced via an explicit allowed-transitions map in `OrdersService` — "a
small lookup table, not a full state-machine library", per
`PROJECT_REQUIREMENTS.md`:

```
Pending    → Accepted, Cancelled
Accepted   → Preparing, Cancelled
Preparing  → Ready, Cancelled
Ready      → Served
Served     → Paid
Paid       → (terminal)
Cancelled  → (terminal)
```

Any transition not listed is rejected with `409`. Cancelling is only ever
possible before `Ready` — a natural consequence of the map, not extra
code. On top of the map, **Kitchen Staff may only set `Accepted`,
`Preparing`, or `Ready`** (`403` otherwise, e.g. Kitchen Staff trying to
mark `Served`) — Manager/Owner/`SYSTEM_ADMIN` may set any status the map
allows, including `Served`, `Paid`, and `Cancelled`.

Every status change (and order creation) recomputes the table's
`OCCUPIED`/`FREE` status from scratch — `OCCUPIED` if the table has *any*
order not in `{Paid, Cancelled}`, else `FREE`. Recomputing rather than
toggling a flag handles multiple concurrent orders per table correctly
(e.g. two separate parties/checks at the same table).

---

## Kitchen Dashboard

`GET /api/v1/restaurants/:restaurantId/orders/kitchen` — "Kitchen sees:
Pending orders, Preparing orders, Ready orders", sorted by creation time
(oldest first, FIFO prep queue). `Accepted` is included too since it's
the real intermediate state between Pending and Preparing in the
transitions map above; the frontend groups it visually as it sees fit.
Open to any authenticated staff, not role-restricted — Kitchen Staff need
it as much as Manager/Owner.

---

## Realtime Updates

Socket.IO (`src/realtime/realtime.gateway.ts`), matching
`PROJECT_REQUIREMENTS.md`'s "Realtime Updates (Scope Clarified)" exactly:
the Kitchen Dashboard subscribes to a room scoped to its `restaurantId`;
the customer order-status view subscribes to a room scoped to its own
`orderId`. Manager Dashboard (Phase 4) is polling-only — no socket work
for it.

A single gateway serves both actor types, authenticated **per
subscribe-event** rather than at connection time (Socket.IO's handshake
doesn't tell us up front which kind of client is connecting):

| Event (client → server) | Auth | Effect |
|---|---|---|
| `kitchen:subscribe` `{ restaurantId, token }` | `token` is a staff JWT, verified against `JWT_SECRET` and checked to actually belong to `restaurantId` | Joins room `kitchen:{restaurantId}`; emits `kitchen:subscribed` back, or `error` (a token for the wrong restaurant is rejected identically to an invalid one). |
| `order:subscribe` `{ orderId }` | Reads the `customer_session` cookie off the socket handshake headers, verifies it, then confirms the order actually belongs to that session | Joins room `order:{orderId}`; emits `order:subscribed` or `error` (an order that isn't this session's own is rejected the same as a nonexistent one — mirrors `OrdersService.findOneForSession`). |

Server-emitted events: `order:created` (to the kitchen room only) and
`order:updated` (to **both** the kitchen room and the specific order
room) — both carry the full order object, the same shape the REST
endpoints return.

Notes on the implementation:
- The staff JWT is verified directly with `jsonwebtoken` (not a full
  `JwtStrategy`/DB round trip) — sufficient for a read-only feed
  subscription; mutating actions still go through the full REST auth path.
- `cors: { origin: true, credentials: true }` on the gateway reflects
  whatever origin connects rather than checking `CORS_ORIGIN` — real
  authorization happens per subscribe-event as above, not at the
  transport/CORS layer, so a permissive handshake is fine here.
- No Redis (or other) adapter for horizontal scaling — a single-instance
  in-memory Socket.IO server is the MVP default; multi-instance
  deployment is a post-MVP hardening item, same spirit as deferring
  Postgres RLS.
- Per "On reconnect, the client re-subscribes and re-fetches current
  state via REST rather than relying on any buffered socket history" —
  there is no server-side event replay/buffering; a reconnecting client
  is expected to re-emit its `subscribe` event and call the
  corresponding `GET` endpoint for current state.

---

## Reviews

"Customer can rate 1-5 stars ... after order completion. Tied to the
customer session that placed the order." Nested under the order it's
for, same `@Public()` + `CustomerSessionGuard` pattern as Menu/Cart/Orders:

| Endpoint | Notes |
|---|---|
| `POST /orders/:orderId/review` | `{ rating: 1-5, comment? }`. `404` if the order doesn't belong to this session (same non-disclosure principle as everywhere else); `409` if the order's status isn't `Paid` yet — "after order completion" is read as the order having actually been paid, the only status representing a successfully completed visit (see schema docs for why `Cancelled` doesn't count). `409` again on a second attempt — `@@unique(orderId)` caps it at one review per order. |
| `GET /orders/:orderId/review` | The calling session's own review for that order, or `404` if none exists yet (or the order isn't theirs). |

Staff-facing: `GET /api/v1/restaurants/:restaurantId/reviews` — every
review for the restaurant, most recent first. Open to any authenticated
staff (unlike the Manager Dashboard below) — reading customer feedback
isn't a sensitive operation. No moderation/delete endpoint for MVP.

---

## Manager Dashboard

`GET /api/v1/restaurants/:restaurantId/analytics/dashboard` —
`MANAGER`/`OWNER`/`SYSTEM_ADMIN` only (`403` for Kitchen Staff — "View
analytics" isn't in their permission list, unlike the mostly-open-to-
any-staff read endpoints elsewhere).

`PROJECT_REQUIREMENTS.md` names the metrics without pinning exact time
windows or which order statuses count as "revenue" — `AnalyticsService`
makes these concrete (see `documentation/database/phase-4-reviews-schema.md`
for the full reasoning):

| Field | Definition |
|---|---|
| `todaysRevenue` | Sum of `Order.total` for `PAID` orders created since the start of today (UTC). |
| `todaysOrdersCount` | Count of that same set — paired with `todaysRevenue`, not all orders regardless of status. |
| `averageOrderValue` | `todaysRevenue / todaysOrdersCount`, or `0` if there were none today (no divide-by-zero). |
| `monthlyRevenue` | Sum of `Order.total` for `PAID` orders created since the start of the current month (UTC). |
| `bestSellingItems` / `worstSellingItems` | Top/bottom 5 `MenuItem`s by total quantity sold, aggregated from `OrderItem` rows on `PAID` orders **this month** (same window as `monthlyRevenue`) — grouped by `menuItemId`, joined back to the *current* `MenuItem.name` for display rather than each row's historical snapshot, which could be stale if the item was renamed. Items never sold in the window simply don't appear (never sold ≠ "worst seller"). |

Only `PAID` orders count anywhere in this endpoint — `Pending`/`Accepted`/
.../`Served` orders aren't realized revenue yet, and `Cancelled` ones
never are. All aggregation is DB-side (`Prisma.aggregate`/`groupBy`), not
"fetch every row and reduce in Node" — scales with order volume instead
of degrading. Revenue sums use `Prisma.Decimal` throughout, same as
everywhere else currency is involved.

Per "Realtime Updates (Scope Clarified)": this dashboard is REST +
client-side polling only, deliberately no socket push — "live analytics
push is a nice-to-have, not required for first release."

---

## Multi-Tenancy Note

This project enforces tenant isolation at the **application layer**:
every repository/service method that touches a tenant-scoped table must
accept and apply a `restaurantId` filter — there is no database-level
Row-Level Security in the MVP (see `PROJECT_REQUIREMENTS.md` for the
full rationale and trade-offs). Automated tests asserting cross-tenant
access is impossible are a required part of every feature module, not
an afterthought.

`src/common/utils/tenant.util.ts`'s `assertTenantAccess(user, resourceRestaurantId)`
is the shared enforcement point: `SYSTEM_ADMIN` is exempt, everyone else
gets `NotFoundException` (never `ForbiddenException`) on a mismatch —
confirming a resource exists in a restaurant you don't belong to is
itself an information leak. `test/restaurants.e2e-spec.ts`,
`test/tables.e2e-spec.ts`, `test/categories.e2e-spec.ts`,
`test/menu-items.e2e-spec.ts`, `test/orders.e2e-spec.ts`,
`test/reviews.e2e-spec.ts`, and `test/analytics.e2e-spec.ts` are concrete
instances of the mandatory HTTP-level cross-tenant test
(`PROJECT_REQUIREMENTS.md`'s "Manager A's JWT cannot fetch Restaurant
B's ... even by guessing IDs"); every future feature module should add
its own version rather than relying solely on the Phase 0 baseline suite.

The customer-facing side (Cart, Orders, Reviews) has the same discipline
applied to a different key: `CartService`/`OrdersService`/`ReviewsService`
scope every query by `customerSessionId` instead of `restaurantId`, and
`CartService` separately validates a `menuItemId` against the session's
own `restaurantId` before allowing it into that cart — see
`test/customer-menu-cart.e2e-spec.ts`, `test/orders.e2e-spec.ts`, and
`test/reviews.e2e-spec.ts`'s cross-restaurant and cross-session isolation
tests. The realtime gateway carries the same rule into its
`order:subscribe` handler (a session may only subscribe to its own
order) — see `test/realtime.e2e-spec.ts`.

---

## Project Status

Business modules are added incrementally, one at a time, per the phased
plan. So far:

- ✅ Project structure (modular, feature-based conventions established)
- ✅ Prisma + PostgreSQL wiring (schema, service, lifecycle management)
- ✅ Environment configuration with validation
- ✅ Docker setup (Dockerfile + dev/full docker-compose)
- ✅ Global error handling, response formatting, security middleware
- ✅ Health check endpoint
- ✅ Phase 0 core entity models (`Restaurant`, `Table`, `User`/`StaffRole`)
- ✅ Baseline tenant-isolation test suite (`test/tenant-isolation.e2e-spec.ts`)
- ✅ Staff email/password authentication (JWT, global guards, seed script)
- ✅ Restaurant CRUD (`src/restaurants/`) with role + tenant-scoping rules
- ✅ Table CRUD (`src/tables/`) with QR token generation/regeneration
- ✅ QR scan endpoint + customer session cookie (`src/qr/`,
      `src/customer-session/`) — **Phase 1 complete**
- ✅ Category CRUD (`src/categories/`) — display order, 409-if-still-has-items delete guard
- ✅ Menu Item CRUD (`src/menu-items/`) — soft delete, availability toggle, Decimal pricing
- ✅ Customer menu browsing + cart (`src/menu/`, `src/cart/`,
      `CustomerSessionGuard`) — **Phase 2 complete**
- ✅ Order placement + status transitions (`src/orders/`) — price
      snapshotting, allowed-transitions map, Kitchen Staff role restriction,
      table-occupancy resync
- ✅ Kitchen Dashboard (`GET .../orders/kitchen`)
- ✅ Realtime Updates (`src/realtime/`) — Socket.IO kitchen + order rooms
      — **Phase 3 complete**
- ✅ Reviews (`src/reviews/`) — one per order, requires `Paid` status,
      session-scoped ownership
- ✅ Manager Dashboard / Analytics (`src/analytics/`) — today's/monthly
      revenue, orders count, average order value, best/worst sellers,
      all Decimal-safe and DB-side aggregated — **Phase 4 complete, all
      four MVP phases done**
- ✅ Transactional email (`src/mail/`, Resend) — mandatory email
      verification at sign-up (a new account is locked out until the link
      is clicked), forgot/reset password, and an Owner's access to their
      own staff accounts: mail a reset link, set a password, "sign in as"
- ⬜ Phase 5: Payments, Subscription, Deployment

See `PROJECT_REQUIREMENTS.md` for the full phased roadmap.

**Known gap carried forward**: `THROTTLE_TTL_MS`/`THROTTLE_LIMIT` have
been sitting in config since Phase 0 but nothing wires them up yet — the
"Minimum Security Baseline for MVP" calls for rate limiting on public,
unauthenticated customer-facing endpoints, and `/qr/:qrToken/scan` is now
the first one that exists. Worth doing as its own focused pass (adding
`@nestjs/throttler` as a global guard) rather than bundled into a feature
slice, but it shouldn't be deferred much longer now that there's a real
public endpoint to protect.

---

## Troubleshooting

**`prisma generate` fails with a network/checksum error**

Prisma downloads platform-specific query-engine binaries from
`binaries.prisma.sh` the first time it runs. If you're on a restricted
network (corporate proxy, sandboxed CI, offline environment) and this
fails:

- Confirm `binaries.prisma.sh` is reachable from your network/allowlist, or
- If you need to proceed without checksum verification in a trusted
  offline environment: `PRISMA_ENGINES_CHECKSUM_IGNORE_MISSING=1 npx prisma generate`

This is a one-time cost per machine/CI image — the engine binaries are
cached after the first successful generate.

**Health check returns 503 / database section shows "down"**

Confirm Postgres is running (`docker compose -f docker-compose.dev.yml ps`)
and that `DATABASE_URL` in `.env` matches the credentials/port Postgres
is actually listening on.
