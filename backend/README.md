# Restaurant SaaS — Backend

Multi-tenant restaurant ordering platform API, built with NestJS, Prisma, and
PostgreSQL.

> **Status**: Foundational scaffold only. No business modules (Restaurant,
> Table, Order, etc.) are implemented yet — see [Project Status](#project-status)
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

Creates and applies the initial migration for the Phase 0 core schema
(`Restaurant`, `Table`, `User`).

> **Prisma 7 note**: the connection URL is no longer set in
> `prisma/schema.prisma` — the CLI (`migrate`, `studio`, `db pull`) reads
> `DATABASE_URL` from `prisma.config.ts`, while `PrismaClient` at runtime
> takes it via an explicit `@prisma/adapter-pg` driver adapter (see
> `src/database/prisma.service.ts`). Both ultimately read the same
> `DATABASE_URL` env var — this only affects how the URL gets plumbed in.

### 5. Start the API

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

---

## Project Structure

```
src/
├── common/                # Cross-cutting concerns shared by all modules
│   ├── decorators/         (empty — added as needed by future modules)
│   ├── filters/             AllExceptionsFilter — global error handling
│   ├── guards/              (empty — added when auth is implemented)
│   └── interceptors/        TransformInterceptor — consistent response envelope
├── config/                  Environment configuration + validation
│   ├── configuration.ts     Typed config factory (single source of truth)
│   └── env.validation.ts    Joi schema — fails fast on invalid/missing env vars
├── database/                 Prisma integration
│   ├── prisma.module.ts     Global module exporting PrismaService
│   └── prisma.service.ts    PrismaClient wrapper with Nest lifecycle hooks
├── health/                   Health check endpoint (/health)
│   ├── health.controller.ts
│   ├── health.module.ts
│   └── prisma.health.ts     Custom indicator: verifies real DB connectivity
├── app.module.ts             Root module — wires config, database, health
└── main.ts                   Bootstrap: security, CORS, validation, versioning

prisma/
└── schema.prisma             Restaurant, Table, User + StaffRole/TableStatus
                               enums (Phase 0 core) — further models added
                               one entity at a time, as each is approved

prisma.config.ts               Prisma 7 CLI config (migrate/studio connection)

test/
├── tenant-isolation.e2e-spec.ts  Baseline cross-tenant isolation suite
└── utils/tenant-fixtures.ts      Shared two-tenant seed/teardown helpers
```

Business/feature modules (Restaurant, Table, Menu, Order, ...) will each
get their own folder under `src/` following the same pattern: a module,
controller, service, DTOs, and (where relevant) guards — added
incrementally, one at a time, per the phased implementation plan.

---

## API Conventions

- **Base path**: `/api/v1/...` (API is versioned from the start via URI
  versioning; `/health` is intentionally excluded from the prefix so
  infrastructure probes have a stable, version-independent path).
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

## Multi-Tenancy Note

This project enforces tenant isolation at the **application layer**:
every repository/service method that touches a tenant-scoped table must
accept and apply a `restaurantId` filter — there is no database-level
Row-Level Security in the MVP (see `PROJECT_REQUIREMENTS.md` for the
full rationale and trade-offs). Automated tests asserting cross-tenant
access is impossible are a required part of every feature module, not
an afterthought.

---

## Project Status

This scaffold intentionally contains **no business logic**. It provides:

- ✅ Project structure (modular, feature-based conventions established)
- ✅ Prisma + PostgreSQL wiring (schema, service, lifecycle management)
- ✅ Environment configuration with validation
- ✅ Docker setup (Dockerfile + dev/full docker-compose)
- ✅ Global error handling, response formatting, security middleware
- ✅ Health check endpoint
- ✅ Phase 0 core entity models (`Restaurant`, `Table`, `User`/`StaffRole`)
- ✅ Baseline tenant-isolation test suite (`test/tenant-isolation.e2e-spec.ts`)
- ⬜ Authentication
- ⬜ Feature modules (Restaurant, Table, Menu, Order, ...) — CRUD, guards, DTOs

See `PROJECT_REQUIREMENTS.md` for the full phased roadmap.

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
