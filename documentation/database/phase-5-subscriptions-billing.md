# Phase 5 — Subscriptions, Trials and Manual EDahabia Payments

Approved design for the models added to `backend/prisma/schema.prisma`
during Phase 5 (billing). See `PROJECT_REQUIREMENTS.md` for the product
requirements these trace back to.

The business model is deliberately small: **one plan (PRO), 5,000 DZD a
month, and one 15-day free trial per business.** Everything below exists
to make those three facts enforceable rather than aspirational.

## Subscription

- One row per restaurant (`@@unique(restaurantId)`), created in the same
  transaction as the restaurant itself — by `UsersService.registerRestaurantOwner`
  for a self-service signup and by `RestaurantsService.create` for an
  admin-provisioned one. `SubscriptionGuard` is fail-closed, so a
  restaurant that existed without a subscription row would be locked out
  of every paid feature; the two writes therefore succeed or fail
  together.
- Holds both halves of the lifecycle — the trial window
  (`trialStartedAt`/`trialEndsAt`) and the paid period
  (`startedAt`/`expiresAt`) — rather than splitting them across two
  models. `TRIAL -> ACTIVE` is a state change of one relationship with
  one tenant, and "when does this restaurant stop working?" must have a
  single answer.
- **Expiry is lazy, not scheduled.** Nothing sweeps the table.
  `SubscriptionsService.resolve()` compares the stored row against `now`
  on every read, returns the corrected status, and writes the correction
  back with an audit event. A cron job would add a moving part to reach
  the same answer a fraction of a second earlier while leaving the API
  wrong in the window between the deadline and the sweep — which is
  precisely the window that matters. The write-back is a guarded
  `UPDATE ... WHERE status = <the status we read>`, so concurrent
  readers produce one transition and one audit row between them.
- **Timezone safety** is a property of the arithmetic, not of a column
  type: every date is an absolute UTC instant and `trialEndsAt` is
  `trialStartedAt + 15 × 24h` (`billing-period.util.ts`). A trial started
  at 23:30 in Algiers ends exactly 15×24 hours later wherever the server
  or the reader sits, and no DST shift can lengthen or shorten it.
  Renewals *are* calendar arithmetic (a subscription bought on the 3rd
  renews on the 3rd), done entirely with UTC getters and clamped at
  month end — 31 January + 1 month is 28 February, never 3 March.
- `SUSPENDED` is reachable only by a platform admin and is not cleared
  by the passage of time. It exists for abuse, chargebacks and disputes,
  where the dates say "paid" and the answer is still "no".

## TrialClaim — one trial per *business*, not per account

The abuse this model exists for is mundane and entirely predictable: the
15 days run out, so the owner registers again with a new email address
and a slightly different restaurant name.

- A trial is claimed against several independent **business identity
  signals** (`BusinessSignalType`), and a later restaurant matching *any
  one* of them is refused a trial:
  - `PHONE` — the restaurant's number, reduced to its trailing national
    digits so `+213 555 01 02 03` and `0555010203` collide. This is why
    `RegisterDto.restaurantPhone` is required, unlike every other
    profile field.
  - `NAME_ADDRESS` — normalized name **plus** address. Name alone is
    deliberately not a signal: several unrelated restaurants plausibly
    share one, and refusing the second its trial would punish an honest
    customer for someone else's choice of name.
  - `OWNER_EMAIL` — canonicalized (case, dots, `+tags` stripped), so the
    cheapest way to mint a "new" owner is closed.
- `restaurantId` is `SetNull`, not `Cascade`. Deleting the restaurant
  must not delete the evidence that it had its trial, or the abuse path
  simply becomes "delete the old restaurant first".
- The normalized value is stored in the clear rather than hashed: an
  admin has to be able to answer "why was this business refused a
  trial?" and fix it when the answer is a wrong number typed by a
  legitimate customer. Hashing would make the row unauditable while
  protecting a phone number the `restaurants` table already holds.
- `@@unique([type, value])` is the real guarantee — two simultaneous
  registrations cannot both pass a read-then-insert eligibility check.
  Provisioning re-reads after its own insert and hands back the trial it
  granted if it lost the race.
- Being refused a trial is **not** a registration error. The restaurant
  and its Owner are created exactly as they would have been; the
  subscription simply starts `EXPIRED` and has to be paid for. Failing
  the signup would turn a legitimate second branch of a chain into a
  dead end with nothing to show for it.

This is not fraud-proof and does not try to be. A determined abuser with
a second phone number and a second address gets a second trial; catching
that needs identity documents no 5,000 DZD plan should be collecting.

## Payment

- Manual EDahabia only (`PaymentMethod.EDAHABIA`). There is deliberately
  **no Edahabia/SATIM API integration** — none is officially available
  to this build, and an unofficial one would be worse than the manual
  flow it replaced. The configured account details (`EDAHABIA_*`) are
  the entire payment integration.
- **Uploading a receipt activates nothing.** A submission creates a
  `PENDING` row and an audit event, and that is all any code path
  reachable by an Owner can do. `PaymentStatus` leaves `PENDING` only
  through the SYSTEM_ADMIN review routes, and only `approve()` touches a
  subscription.
- `amount`, `currency` and `periodMonths` are written from
  `BillingPlanService` at submission time and never from the request
  body. `SubmitPaymentDto` has no such fields, and the global
  `ValidationPipe` runs with `forbidNonWhitelisted`, so a client sending
  `amount: 1` or `status: "APPROVED"` is rejected outright rather than
  quietly ignored.
- `proofFileName` is a **storage reference, not a URL**. Receipts are
  written to `PAYMENT_PROOF_DIR`, a directory nothing serves — separate
  from `UPLOAD_DIR`, which `main.ts` publishes as static assets. A
  receipt is streamed back only through an authorized endpoint, under
  `Cache-Control: no-store` and `X-Content-Type-Options: nosniff`.
- One pending payment per restaurant at a time, and a transaction
  reference may not be reused. Without both, the obvious accident
  (double-clicking Submit) and the obvious abuse (flooding the review
  queue) are indistinguishable to the admin who has to read them. A
  rejection re-opens the slot immediately.
- Approval extends from `max(now, current expiresAt)`: renewing early
  keeps the unused days, renewing after a lapse starts a fresh month
  rather than charging for the time the restaurant was switched off. The
  status change is a compare-and-set on `PENDING`, so two admins
  clicking Approve buy one month, not two.
- `reviewedById`/`reviewedAt`/`rejectionReason` record who decided,
  when, and why. Rejection reasons are mandatory and length-checked: "no"
  leaves the Owner choosing between three different fixes.

## SubscriptionEvent — the audit trail

- Append-only. Nothing in the application updates or deletes a row; an
  audit row that can be edited is not an audit row.
- `actorId` is a `SetNull` foreign key *and* `actorEmail`/`actorRole`
  are copied alongside it, so deleting an admin account does not erase
  who approved a payment.
- Written inside the same transaction as the change it records, for
  every trial grant/denial/expiry, every payment submission and
  decision, and every activation, suspension and reinstatement.

## What "expired" costs a restaurant (and what it does not)

`SubscriptionGuard` runs last in the global guard chain — after
identity, verification and role, because a 402 handed to someone whose
role never permitted the route would be actively misleading. It denies
every authenticated tenant-scoped route unless the handler carries
`@AllowWithoutSubscription()`, which only billing, authentication and
reading one's own restaurant profile do (an expired Owner has to be able
to sign in and reach the page that lets them pay).

The customer-facing surface has no staff token for the guard to read, so
it is gated where the restaurant is actually known: `QrService.scan`
and both order-creation paths in `OrdersService`.

Nothing is deleted, hidden or migrated when a subscription lapses. The
menu, the orders and the history stay exactly where they are and come
straight back the moment a payment is approved — asserted directly in
`test/subscriptions-access.e2e-spec.ts`.
