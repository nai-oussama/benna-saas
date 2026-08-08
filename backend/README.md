# Restaurant SaaS — Backend

Multi-tenant restaurant ordering platform API, built with NestJS, Prisma, and
PostgreSQL.

> **Status**: Phase 1 complete — staff authentication, Restaurant/Table
> CRUD (with QR tokens), and the QR scan → customer session flow. Further
> business modules (Menu, Order, etc.) are not implemented yet — see
> [Project Status](#project-status) below.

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

Creates and applies the initial migration for the Phase 0 core schema
(`Restaurant`, `Table`, `User`).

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

There is no self-service staff signup — employees are provisioned by an
Owner/Manager, not a public registration endpoint (see
`PROJECT_REQUIREMENTS.md`) — so the first login-able accounts have to come
from a seed. Creates a demo restaurant plus an `OWNER`, `MANAGER`,
`KITCHEN_STAFF`, and a restaurant-less `SYSTEM_ADMIN`. Idempotent; prints
each account's email/password to the console. Override the owner's
credentials via `SEED_OWNER_EMAIL`/`SEED_OWNER_PASSWORD` in `.env`.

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
│   │                                user still exists on every request
│   ├── dto/login.dto.ts
│   ├── auth.controller.ts    POST /auth/login (public), GET /auth/me
│   ├── auth.service.ts       validateUser() / login() — hashing, JWT signing
│   └── auth.module.ts
├── users/                    Staff user lookups (read-only for now)
│   ├── users.service.ts      findByEmail / findById, used by AuthModule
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
├── common/                   Cross-cutting concerns shared by all modules
│   ├── decorators/            Public(), Roles(), CurrentUser()
│   ├── filters/                AllExceptionsFilter — global error handling
│   ├── guards/                 JwtAuthGuard, RolesGuard (both global)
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
├── schema.prisma             Restaurant, Table, User + StaffRole/TableStatus
│                             enums (Phase 0 core) — further models added
│                             one entity at a time, as each is approved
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
└── utils/
    ├── test-app.ts               Shared e2e bootstrap (mirrors main.ts)
    └── tenant-fixtures.ts        Two-tenant seed/teardown, real login
                                  creds, seedAdditionalUser() for
                                  multi-role-per-tenant test scenarios
```

Business/feature modules (Menu, Order, ...) will each get their own
folder under `src/` following the same pattern as `restaurants/`/`tables/`:
a module, controller, service, DTOs, and (where relevant) role/tenant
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
  unauthenticated access (used today by `/auth/login`, `/health`, and
  `POST /qr/:qrToken/scan`; Phase 2's customer-facing menu/cart endpoints
  will use it too — they authenticate via the customer session cookie
  instead, a completely separate mechanism from this staff JWT).
- `@Roles(StaffRole.MANAGER, StaffRole.OWNER)` on top of that restricts a
  route to specific roles (`RolesGuard`, also global) — the hardcoded
  per-role check described in "Role Enforcement (MVP)", not a dynamic
  permission engine.
- MVP is a single JWT access token (`JWT_EXPIRES_IN`, default 12h — a
  staff shift) with no refresh-token flow; kept deliberately simple. The
  JWT payload carries `sub` (user id), `restaurantId`, and `role` — the
  same `restaurantId` every future tenant-scoped query must filter by.
- Every request re-verifies the user still exists in the DB
  (`JwtStrategy.validate`), not just that the token's signature is valid —
  so a deleted/deactivated staff account loses access immediately rather
  than waiting for its token to expire.
- There's no self-service signup. `npm run prisma:seed` bootstraps the
  first accounts for local development (see step 5 above); a real
  "Manager creates an employee" endpoint is a later feature slice.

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
| `PATCH .../tables/:id` | `MANAGER`, `OWNER`, `SYSTEM_ADMIN` | `tableNumber` only. `status` is never client-settable — it's derived from order state starting in Phase 3. |
| `DELETE .../tables/:id` | `MANAGER`, `OWNER`, `SYSTEM_ADMIN` | |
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
  sessions. Phase 2's cart and Phase 3's orders will key off this
  `sessionId`, not off `restaurantId`/`tableId` directly.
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
- **Not yet built**: anything that *reads* this cookie back (Phase 2's
  cart, Phase 3's order-status lookups scoped to the originating session).
  `CustomerSessionService.verify()` exists and is unit-tested, ready for
  those phases to call — this slice only issues the cookie.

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
itself an information leak. `test/restaurants.e2e-spec.ts` and
`test/tables.e2e-spec.ts` are concrete instances of the mandatory
HTTP-level cross-tenant test (`PROJECT_REQUIREMENTS.md`'s "Manager A's
JWT cannot fetch Restaurant B's ... even by guessing IDs"); every future
feature module should add its own version rather than relying solely on
the Phase 0 baseline suite.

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
- ⬜ Phase 2: Categories, Menu, Cart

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
