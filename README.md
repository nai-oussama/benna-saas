# Restaurant SaaS

Multi-tenant restaurant ordering platform. Customers scan a QR code on their
table to browse that restaurant's menu and order; staff manage the restaurant,
menu, orders, kitchen queue, analytics, and reviews from a dashboard.

| Package | Stack | Dev port |
|---|---|---|
| [`backend/`](backend/README.md) | NestJS 11, Prisma 7, PostgreSQL 16 | 3000 |
| `frontend/` | Next.js 16 (App Router), React 19, Tailwind 4 | 3001 |

Staff sign-in, image uploads and live order updates go through
[Supabase](https://supabase.com) (Auth, Storage, Realtime); the data itself
is plain PostgreSQL accessed through Prisma.

Requirements and phase breakdown live in
[`PROJECT_REQUIREMENTS.md`](PROJECT_REQUIREMENTS.md); schema notes are in
[`documentation/database/`](documentation/database).

---

## Prerequisites

- Node.js 22+ and npm 10+
- Docker & Docker Compose (for local PostgreSQL)
- A Supabase project (the free tier is enough) for auth, storage and
  realtime — its URL and keys go in both apps' env files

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
address in both apps (replace `192.168.1.42` with yours):

`frontend/.env.local`

```bash
NEXT_PUBLIC_API_URL=http://192.168.1.42:3000/api/v1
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

## Deployment

Both apps run on Vercel (team `benna1`); the database, auth, storage and
realtime are one Supabase project in `eu-west-1`.

| Vercel project | Directory | Production URL |
|---|---|---|
| `benna-api` | `backend/` | https://benna-api.vercel.app (functions in `dub1`, next to the database) |
| `benna-web` | `frontend/` | https://benna-web.vercel.app |

The browser only ever talks to `benna-web`: it rewrites `/api/*` to the API
(`API_PROXY_ORIGIN`), so the customer session cookie is first-party rather
than a cross-site cookie that Safari would drop.

**Environment variables.** The full list with explanations is in
`backend/.env.example` and `frontend/.env.local.example`. In production:

- API: `DATABASE_URL` (Supabase transaction pooler, port 6543), the three
  `SUPABASE_*` values, `CUSTOMER_SESSION_SECRET`,
  `IMPERSONATION_TOKEN_SECRET`, `REALTIME_CHANNEL_SECRET` (each a different
  `openssl rand -base64 48`), `CORS_ORIGIN` and `APP_URL` set to the
  frontend URL, `TRUST_PROXY` (proxy hop count — see the comment in
  `backend/.env.example`), `EDAHABIA_ACCOUNT_NUMBER`,
  `EDAHABIA_ACCOUNT_NAME`.
- Web: `NEXT_PUBLIC_API_URL=https://benna-web.vercel.app/api/v1`,
  `API_PROXY_ORIGIN=https://benna-api.vercel.app`,
  `NEXT_PUBLIC_APP_BASE_URL`, `NEXT_PUBLIC_SUPABASE_URL`,
  `NEXT_PUBLIC_SUPABASE_ANON_KEY`.

**Email** is sent by Supabase Auth only (sign-up confirmation and password
reset); the API holds no mail credential. Supabase's built-in sender only
reaches your Supabase team's own addresses, a few an hour, so production
needs a custom SMTP server under Dashboard > Authentication > Emails > SMTP
Settings. Without a domain of your own, Brevo (verify a single sender
address, 300 emails/day free) or Gmail with an App Password both work; with
one, any SMTP provider can send from it. In Authentication > URL
Configuration, set the Site URL to the frontend and allow
`https://benna-web.vercel.app/**` as a redirect URL.

**Database changes** are not applied by the deploy. Run them from a machine
with the production connection strings in `backend/.env`:

```bash
cd backend
DIRECT_URL=<session pooler, port 5432> npm run prisma:migrate:deploy
```

**First admin.** A fresh database has no users and must never be seeded.
Create the single platform admin once; the generated password is written
only to the given file:

```bash
npm run create:admin -- admin@example.com "Platform Admin" ./admin-password.txt
```

**Deploying.** `vercel --prod` from `backend/` and `frontend/`, or connect
each Vercel project to the repository with the matching root directory.
`/health` on the API reports whether it can reach the database.

---

## Project status

All phases are implemented: staff auth and role-based authorization,
restaurant/table/QR management, categories and menu items, the customer
menu/cart/order flow with live status, kitchen dashboard, manager analytics,
reviews, and billing — one PRO plan with a 15-day trial per business and
manual EDahabia payments confirmed by a platform admin (see
[`phase-5-subscriptions-billing.md`](documentation/database/phase-5-subscriptions-billing.md)).

Not built: online card payments (needs a SATIM/CIB merchant account) and a
nonce-based script Content-Security-Policy.
