# Restaurant SaaS — Frontend

Next.js (App Router) frontend for the multi-tenant restaurant ordering
platform: the customer QR → menu → cart → order → status → review flow,
and the staff dashboard (auth, restaurant/table/QR management, menu
management, kitchen dashboard, order management, analytics, reviews).

> **Status**: Covers all four backend MVP phases, plus restaurant sign-up,
> staff account management, the public restaurant listing, and delivery
> ordering. Payments/subscriptions (Phase 5) are not implemented.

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

### Public (no auth, no session — before anyone has scanned anything)

| Route | Purpose |
|---|---|
| `/` | Landing page: hero search and the top-rated restaurants |
| `/restaurants` | The listing — search, sort by nearest/top-rated, filter to ones that deliver |
| `/restaurants/[id]` | One restaurant's public profile: full menu, reviews, contact details |

Each restaurant chooses what its listing is for — a Manager or Owner
setting on `/staff/restaurant`, saved the moment it's switched:

- **Taking delivery orders** — earns a Delivery badge, appears in the
  "Delivers" filter, and its profile page gets Add buttons on every menu
  item plus a basket. A visitor fills the basket, enters name, phone and
  address, and places the order. No account, no cookie, no QR scan: the
  basket lives in component state and nothing is written server-side until
  Place order. The order arrives in the restaurant's Orders and Kitchen
  boards like any other, showing the customer and address where a dine-in
  order shows a table number.
- **Showcase only** (the default) — menu, photos and ratings browsable,
  with no add controls anywhere. Dine-in ordering needs a cart, a cart
  needs a session, and a session only exists after a QR scan, so a button
  there could not work.

Filters live in the URL (`?search=`, `?sort=`, `?delivery=`) so a set of
results can be shared or bookmarked.

### Staff (JWT bearer token, stored in `localStorage`)

| Route | Roles |
|---|---|
| `/staff/login` | — |
| `/staff/register` | — (creates a restaurant + its Owner, then stops at "check your inbox" — no session until the address is confirmed) |
| `/staff/forgot-password` | — (asks the backend to mail a reset link) |
| `/staff/reset-password` | — (redeems `?token=` from that email, then signs in) |
| `/staff/verify-email` | — (redeems `?token=` from the sign-up email; unlocks the account, then sends you to sign in) |
| `/staff/kitchen` | Kitchen Staff, Manager, Owner |
| `/staff/orders` | Kitchen Staff, Manager, Owner |
| `/staff/tables` | Manager, Owner |
| `/staff/categories`, `/staff/menu` | Manager, Owner |
| `/staff/analytics` | Manager, Owner |
| `/staff/reviews` | Kitchen Staff, Manager, Owner |
| `/staff/restaurant` | view: all staff · edit: Owner |
| `/staff/team` | Manager, Owner, System Admin |
| `/staff/admin/restaurants` | System Admin only |

The three unauthenticated pages above are reached from an email, so they
live outside `(dashboard)` and its `RequireAuth`. Each reads its token
from the query string via `useSearchParams`, which needs a `Suspense`
boundary above it or the whole route drops out of static rendering.

`/staff/team` creates sign-in accounts for hall staff (Manager / Kitchen
Staff). It's the one restaurant-scoped page a System Admin can use: it
picks a restaurant explicitly instead of resolving "my restaurant" from
the signed-in user, which a System Admin has no answer for. A Manager
sees only Kitchen Staff in the role picker — the API enforces the same.

Each row on that page also carries what an Owner can do to the account:
email a reset link, set a password outright, sign in as them, or remove
them. "Sign in as" is Owner/System Admin only, and the address column
flags any staff email that hasn't been confirmed — a reset link sent to
an unconfirmed address may never be read.

The frontend nav/role gates are a UX convenience — the API enforces the
real restriction via `@Roles()` guards regardless of what's shown here.

---

## Architecture notes

- **Image fields** (`ImageUploadField`): every image on the staff side —
  restaurant logo, cover photo, menu-item photo — takes either an
  uploaded file or a pasted URL. Uploading `POST`s to `/uploads/image`
  and writes the returned URL into the same field the text box holds, so
  everything downstream stays one URL string and knows nothing about how
  it got there. The upload fires on picking the file, not on form submit,
  because the preview is the confirmation that the right image was
  chosen. `src/lib/api/uploads.ts` bypasses the shared `api` helper
  deliberately: multipart needs the browser to set its own
  `Content-Type` boundary.
- **API client** (`src/lib/api/`): a thin `fetch` wrapper (`client.ts`)
  that unwraps the backend's `{ success, data }` envelope and normalizes
  errors into `ApiError`, plus one module per resource. Decimal fields
  (price, totals) arrive as numeric strings — always format them via
  `src/lib/format.ts`, never do arithmetic on the raw string.
- **Staff auth** (`src/lib/auth/`): JWT stored in `localStorage`,
  revalidated against `GET /auth/me` on load. `RequireAuth` gates the
  whole `/staff` dashboard; `RoleGate` restricts individual pages.
- **Impersonation** ("sign in as", `src/lib/auth/auth-context.tsx`): the
  Owner's own session is parked under a second `localStorage` key while
  the borrowed one occupies the usual one, so "return to my account" is a
  restore rather than a second sign-in. The borrowed token lasts an hour;
  when it expires mid-shift, the parked session is adopted instead of
  dumping the Owner at the login screen. `SessionBanners` keeps a banner
  on screen the whole time — the real risk of the feature is losing track
  of whose account you're changing things in.
- **Email verification** (`ResendVerification`): a wall, not a nag. A
  self-service sign-up ends on a "check your inbox" screen rather than in
  the dashboard — `register()` starts no session, because the backend
  issues none until the emailed link is clicked. Signing in before that
  fails with a 403 the API tags `EmailNotVerified`, which the login page
  branches on (`ApiError.errorCode`) to offer a fresh link. There is no
  in-dashboard banner: everyone who can reach the dashboard is already
  verified.
  - The resend control never reports whether mail was actually sent. The
    endpoint answers `202` for an unknown address, an unverified one and
    an already-verified one alike, so wording like "sent!" would leak
    through the UI exactly what the API refuses to disclose.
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
