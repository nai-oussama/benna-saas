# Restaurant SaaS

Multi-tenant restaurant ordering platform. Customers scan a QR code on their
table to browse that restaurant's menu and order; staff manage the restaurant,
menu, orders, kitchen queue, analytics, and reviews from a dashboard.

| Package | Stack | Dev port |
|---|---|---|
| [`backend/`](backend/README.md) | NestJS 11, Prisma 7, PostgreSQL 16, Socket.IO | 3000 |
| `frontend/` | Next.js 16 (App Router), React 19, Tailwind 4 | 3001 |

Requirements and phase breakdown live in
[`PROJECT_REQUIREMENTS.md`](PROJECT_REQUIREMENTS.md); schema notes are in
[`documentation/database/`](documentation/database).

---

## Prerequisites

- Node.js 22+ and npm 10+
- Docker & Docker Compose (for local PostgreSQL)

---

## Run it locally

Four steps, from a clean checkout. Backend details are expanded in
[`backend/README.md`](backend/README.md).

### 1. Backend

```bash
cd backend
npm install                                   # also runs prisma generate
cp .env.example .env                           # defaults match docker-compose.dev.yml
docker compose -f docker-compose.dev.yml up -d # PostgreSQL only
npm run prisma:migrate:dev                     # apply migrations
npm run prisma:seed                            # demo restaurant + staff users
npm run start:dev                              # http://localhost:3000/api/v1
```

### 2. Frontend

In a second terminal:

```bash
cd frontend
npm install
cp .env.local.example .env.local
npm run dev                                    # http://localhost:3001
```

### 3. Sign in

`prisma:seed` creates one demo restaurant and one user per role. Passwords come
from `.env` (`SEED_OWNER_PASSWORD`) or fall back to `ChangeMe123!`:

| Role | Email |
|---|---|
| Owner | `owner@demo-restaurant.test` |
| Manager | `manager@demo-restaurant.test` |
| Kitchen staff | `kitchen@demo-restaurant.test` |
| System admin | `admin@platform.test` |

Log in at http://localhost:3001/staff/login. Seed credentials are for local
development only — never seed them into a deployed environment.

### 4. Walk the customer flow

Create a table under **Tables**, open its QR dialog, and scan or open the
encoded `/t/<qrToken>` URL. That link resolves to exactly one restaurant and
table, opens the menu, and carries the customer session through cart → order →
live status → review.

---

## Testing from a phone on the same Wi-Fi

No IP addresses are hardcoded anywhere — LAN access is entirely environment
driven. Find your Mac's LAN IP with `ipconfig getifaddr en0`, then set the same
address in three places (replace `192.168.1.42` with yours):

`frontend/.env.local`

```bash
NEXT_PUBLIC_API_URL=http://192.168.1.42:3000/api/v1
NEXT_PUBLIC_SOCKET_URL=http://192.168.1.42:3000
NEXT_PUBLIC_APP_BASE_URL=http://192.168.1.42:3001
```

`backend/.env` — allow both origins so the Mac browser keeps working:

```bash
CORS_ORIGIN=http://localhost:3001,http://192.168.1.42:3001
```

Restart both dev servers. `NEXT_PUBLIC_APP_BASE_URL` is what gets baked into
printed QR codes and what tells Next.js to accept dev requests from that origin,
so QR codes generated before the change still point at the old host — regenerate
them from the Tables page after switching.

---

## Checks

```bash
# Backend
cd backend
npx tsc --noEmit          # typecheck
npm run lint              # eslint (--fix)
npm run build             # nest build
npm test                  # unit tests — no database required
npm run test:e2e          # e2e — requires PostgreSQL running

# Frontend
cd frontend
npx tsc --noEmit          # typecheck
npm run lint              # eslint
npm run build             # production build
```

---

## Project status

MVP phases 0–4 are complete: staff auth and role-based authorization,
restaurant/table/QR management, categories and menu items, the customer
menu/cart/order flow, kitchen dashboard with Socket.IO realtime updates, manager
analytics, and reviews. Phase 5 (payments, subscriptions, deployment) is not
implemented.
