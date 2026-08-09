# Restaurant SaaS — Frontend

Next.js (App Router) frontend for the multi-tenant restaurant ordering
platform: the customer QR → menu → cart → order → status → review flow,
and the staff dashboard (auth, restaurant/table/QR management, menu
management, kitchen dashboard, order management, analytics, reviews).

> **Status**: Covers all four backend MVP phases. Payments/subscriptions
> (Phase 5) and staff employee management (no backend endpoints yet) are
> not implemented.

---

## Tech stack

| Layer | Choice |
|---|---|
| Framework | Next.js 16 (App Router, Turbopack) |
| UI | React 19, TailwindCSS 4, shadcn/ui (`base-nova` style, Base UI primitives) |
| Realtime | socket.io-client |
| QR codes | react-qr-code |

---

## Prerequisites

- Node.js 22+
- The backend API running (see `../backend/README.md`) — this app has no
  data of its own, it's a pure client of that API.

---

## Getting started

```bash
npm install
cp .env.local.example .env.local   # defaults match the backend's local dev setup
npm run dev
```

The dev server runs on **http://localhost:3001** (not the Next.js
default 3000) — the backend's `CORS_ORIGIN` and the customer session
cookie's cross-origin behavior are both configured around this port.
Change `PORT` in the backend's `.env` instead of changing this app's
port, unless you also update `CORS_ORIGIN` to match.

### Environment variables

See `.env.local.example`:

- `NEXT_PUBLIC_API_URL` — backend REST base, including the versioned
  prefix (default `http://localhost:3000/api/v1`).
- `NEXT_PUBLIC_SOCKET_URL` — backend origin for the Socket.IO connection,
  no path prefix (default `http://localhost:3000`).

---

## Routes

### Customer (no auth — scoped by an HttpOnly session cookie)

| Route | Purpose |
|---|---|
| `/t/[qrToken]` | Scans the table QR code, establishes the session, redirects to `/menu` |
| `/menu` | Browse/search the menu, add items to cart |
| `/cart` | Edit quantities/notes, place the order |
| `/orders` | This session's past/active orders |
| `/orders/[orderId]` | Live order status (Socket.IO) + review form once Paid |

A customer never picks a restaurant — the QR token alone determines it.

### Staff (JWT bearer token, stored in `localStorage`)

| Route | Roles |
|---|---|
| `/staff/login` | — |
| `/staff/kitchen` | Kitchen Staff, Manager, Owner |
| `/staff/orders` | Kitchen Staff, Manager, Owner |
| `/staff/tables` | Manager, Owner |
| `/staff/categories`, `/staff/menu` | Manager, Owner |
| `/staff/analytics` | Manager, Owner |
| `/staff/reviews` | Kitchen Staff, Manager, Owner |
| `/staff/restaurant` | view: all staff · edit: Owner |
| `/staff/admin/restaurants` | System Admin only |

The frontend nav/role gates are a UX convenience — the API enforces the
real restriction via `@Roles()` guards regardless of what's shown here.

---

## Architecture notes

- **API client** (`src/lib/api/`): a thin `fetch` wrapper (`client.ts`)
  that unwraps the backend's `{ success, data }` envelope and normalizes
  errors into `ApiError`, plus one module per resource. Decimal fields
  (price, totals) arrive as numeric strings — always format them via
  `src/lib/format.ts`, never do arithmetic on the raw string.
- **Staff auth** (`src/lib/auth/`): JWT stored in `localStorage`,
  revalidated against `GET /auth/me` on load. `RequireAuth` gates the
  whole `/staff` dashboard; `RoleGate` restricts individual pages.
- **Customer session** (`src/lib/customer/`): the actual auth boundary is
  the backend's HttpOnly `customer_session` cookie — JS can't read it.
  `session-store.ts` caches the scan result (restaurant name, currency,
  table label) in `localStorage` purely for display; if it's missing or
  stale, the worst case is a generic label, never a security issue.
- **Realtime** (`src/lib/socket.ts`): one Socket.IO connection per page
  (kitchen dashboard, order status), not a shared singleton — they
  subscribe with different credentials and have independent lifecycles.

---

## Scripts

```bash
npm run dev     # dev server on :3001
npm run build   # production build
npm run start   # serve the production build on :3001
npm run lint    # eslint
```
