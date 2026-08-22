-- CreateEnum
CREATE TYPE "SubscriptionPlan" AS ENUM ('PRO');

-- CreateEnum
CREATE TYPE "SubscriptionStatus" AS ENUM ('TRIAL', 'ACTIVE', 'EXPIRED', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('EDAHABIA');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "BusinessSignalType" AS ENUM ('PHONE', 'NAME_ADDRESS', 'OWNER_EMAIL');

-- CreateEnum
CREATE TYPE "SubscriptionEventType" AS ENUM ('TRIAL_STARTED', 'TRIAL_DENIED', 'TRIAL_EXPIRED', 'PAYMENT_SUBMITTED', 'PAYMENT_APPROVED', 'PAYMENT_REJECTED', 'SUBSCRIPTION_ACTIVATED', 'SUBSCRIPTION_EXPIRED', 'SUBSCRIPTION_SUSPENDED', 'SUBSCRIPTION_REINSTATED');

-- CreateTable
CREATE TABLE "subscriptions" (
    "id" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "plan" "SubscriptionPlan" NOT NULL DEFAULT 'PRO',
    "status" "SubscriptionStatus" NOT NULL DEFAULT 'TRIAL',
    "trialStartedAt" TIMESTAMP(3),
    "trialEndsAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payments" (
    "id" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "subscriptionId" TEXT NOT NULL,
    "amount" DECIMAL(10,2) NOT NULL,
    "currency" TEXT NOT NULL,
    "method" "PaymentMethod" NOT NULL DEFAULT 'EDAHABIA',
    "status" "PaymentStatus" NOT NULL DEFAULT 'PENDING',
    "periodMonths" INTEGER NOT NULL DEFAULT 1,
    "proofFileName" TEXT NOT NULL,
    "proofMimeType" TEXT NOT NULL,
    "proofBytes" INTEGER NOT NULL,
    "transactionReference" TEXT,
    "submittedById" TEXT,
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "rejectionReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscription_events" (
    "id" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "subscriptionId" TEXT,
    "paymentId" TEXT,
    "type" "SubscriptionEventType" NOT NULL,
    "actorId" TEXT,
    "actorEmail" TEXT,
    "actorRole" "StaffRole",
    "detail" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "subscription_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "trial_claims" (
    "id" TEXT NOT NULL,
    "type" "BusinessSignalType" NOT NULL,
    "value" TEXT NOT NULL,
    "restaurantId" TEXT,
    "claimedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "trial_claims_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "subscriptions_restaurantId_key" ON "subscriptions"("restaurantId");

-- CreateIndex
CREATE INDEX "subscriptions_status_expiresAt_idx" ON "subscriptions"("status", "expiresAt");

-- CreateIndex
CREATE INDEX "payments_status_submittedAt_idx" ON "payments"("status", "submittedAt");

-- CreateIndex
CREATE INDEX "payments_restaurantId_submittedAt_idx" ON "payments"("restaurantId", "submittedAt");

-- CreateIndex
CREATE INDEX "subscription_events_restaurantId_createdAt_idx" ON "subscription_events"("restaurantId", "createdAt");

-- CreateIndex
CREATE INDEX "subscription_events_subscriptionId_createdAt_idx" ON "subscription_events"("subscriptionId", "createdAt");

-- CreateIndex
CREATE INDEX "trial_claims_restaurantId_idx" ON "trial_claims"("restaurantId");

-- CreateIndex
CREATE UNIQUE INDEX "trial_claims_type_value_key" ON "trial_claims"("type", "value");

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "restaurants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "restaurants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "subscriptions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_submittedById_fkey" FOREIGN KEY ("submittedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_events" ADD CONSTRAINT "subscription_events_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "restaurants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_events" ADD CONSTRAINT "subscription_events_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "subscriptions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_events" ADD CONSTRAINT "subscription_events_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "payments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_events" ADD CONSTRAINT "subscription_events_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trial_claims" ADD CONSTRAINT "trial_claims_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "restaurants"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Backfill: every restaurant that already existed when billing was
-- introduced gets a subscription row, because SubscriptionGuard is
-- fail-closed — a restaurant without one can use no paid feature at all.
-- They are grandfathered onto a fresh 15-day trial rather than switched
-- off mid-service, and the same trial claims are written for them as a
-- new signup would get, so an existing business cannot re-register later
-- to earn a second free trial.
INSERT INTO "subscriptions" ("id", "restaurantId", "plan", "status", "trialStartedAt", "trialEndsAt", "createdAt", "updatedAt")
SELECT gen_random_uuid(), r."id", 'PRO', 'TRIAL', NOW(), NOW() + INTERVAL '15 days', NOW(), NOW()
FROM "restaurants" r
WHERE NOT EXISTS (SELECT 1 FROM "subscriptions" s WHERE s."restaurantId" = r."id");

-- One claim per grandfathered restaurant's phone, where it gave one.
-- Normalization mirrors normalizePhoneSignal() in
-- src/subscriptions/business-identity.util.ts: digits only, then the
-- trailing 9 national digits.
INSERT INTO "trial_claims" ("id", "type", "value", "restaurantId", "claimedAt")
SELECT gen_random_uuid(), 'PHONE', RIGHT(REGEXP_REPLACE(r."phone", '\D', '', 'g'), 9), r."id", NOW()
FROM "restaurants" r
WHERE r."phone" IS NOT NULL
  AND LENGTH(REGEXP_REPLACE(r."phone", '\D', '', 'g')) >= 8
ON CONFLICT ("type", "value") DO NOTHING;

-- And one per Owner email, lowercased. The +tag/dot canonicalization the
-- application does is deliberately not reproduced here: this backfill
-- must not be a second, drifting implementation of that rule, and the
-- exact-address claim is the one that matters for an existing account.
INSERT INTO "trial_claims" ("id", "type", "value", "restaurantId", "claimedAt")
SELECT gen_random_uuid(), 'OWNER_EMAIL', LOWER(u."email"), u."restaurantId", NOW()
FROM "users" u
WHERE u."role" = 'OWNER' AND u."restaurantId" IS NOT NULL
ON CONFLICT ("type", "value") DO NOTHING;
