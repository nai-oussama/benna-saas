"use client";

import { useCallback, useRef, useState } from "react";
import {
  BadgeCheck,
  CalendarClock,
  CircleAlert,
  Copy,
  CreditCard,
  Loader2,
  Receipt,
  ShieldCheck,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  PaymentStatusBadge,
  SubscriptionStatusBadge,
} from "@/components/staff/billing-badges";
import { PageHeader } from "@/components/staff/page-header";
import { PaymentProofDialog } from "@/components/staff/payment-proof-dialog";
import { FormSkeleton } from "@/components/shared/loading-skeletons";
import { ApiError } from "@/lib/api/client";
import {
  ACCEPTED_RECEIPT_TYPES,
  MAX_RECEIPT_BYTES,
  subscriptionsApi,
} from "@/lib/api/subscriptions";
import type { Payment, Plan, Subscription } from "@/lib/api/types";
import { useAuth } from "@/lib/auth/auth-context";
import { RoleGate } from "@/lib/auth/require-auth";
import { formatDateTime, formatMoney } from "@/lib/format";
import { useAsync } from "@/lib/hooks/use-async";

/**
 * The Owner's billing page: what PRO costs, where their subscription
 * stands, how to pay, and what happened to the receipts they sent.
 *
 * Everything on it that matters — the status, the days left, the amount
 * due — is read from the API rather than derived here. The temptation is
 * to compute "days left" from `trialEndsAt` in the browser; the reason
 * not to is that the browser's clock is not the one the API enforces
 * against, and a phone two days out of sync would show a trial the
 * server has already ended.
 */
export default function SubscriptionPage() {
  return (
    <RoleGate roles={["OWNER"]}>
      <SubscriptionContent />
    </RoleGate>
  );
}

function SubscriptionContent() {
  const { token } = useAuth();

  const fetchSubscription = useCallback(
    () => subscriptionsApi.mine(token as string),
    [token],
  );
  const fetchPlan = useCallback(
    () => subscriptionsApi.plan(token as string),
    [token],
  );
  const fetchPayments = useCallback(
    () => subscriptionsApi.payments(token as string),
    [token],
  );

  const subscription = useAsync<Subscription>(fetchSubscription);
  const plan = useAsync<Plan>(fetchPlan);
  const payments = useAsync<Payment[]>(fetchPayments);

  const refreshAll = useCallback(() => {
    subscription.refetch();
    payments.refetch();
  }, [subscription, payments]);

  if (subscription.isLoading || plan.isLoading) {
    return (
      <div>
        <PageHeader title="Subscription" description="Your PRO plan." />
        <FormSkeleton fields={4} />
      </div>
    );
  }

  if (subscription.error || !subscription.data || !plan.data) {
    return (
      <div>
        <PageHeader title="Subscription" description="Your PRO plan." />
        <Alert variant="destructive">
          <CircleAlert />
          <AlertTitle>Couldn&apos;t load your subscription</AlertTitle>
          <AlertDescription>
            {subscription.error ?? "Please try again."}
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Subscription"
        description="Your PRO plan, payments and billing history."
        action={
          <SubscriptionStatusBadge
            status={subscription.data.status}
            className="h-7 px-3 text-sm"
          />
        }
      />

      <StatusPanel subscription={subscription.data} />

      <div className="grid gap-6 lg:grid-cols-[1.15fr_1fr]">
        <PlanPanel plan={plan.data} subscription={subscription.data} />
        <SubmitPaymentPanel
          subscription={subscription.data}
          onSubmitted={refreshAll}
        />
      </div>

      <PaymentHistory
        payments={payments.data ?? []}
        isLoading={payments.isLoading}
        currency={subscription.data.currency}
      />
    </div>
  );
}

/**
 * The one thing the Owner came to find out: is my restaurant working,
 * and until when.
 *
 * Deliberately loud when it is bad news and quiet when it isn't — an
 * expired subscription is red and says what still exists (everything),
 * because the fear the moment a restaurant stops serving is that the
 * menu and the orders are gone.
 */
function StatusPanel({ subscription }: { subscription: Subscription }) {
  const { status, entitled, daysRemaining } = subscription;
  const deadline =
    status === "TRIAL" ? subscription.trialEndsAt : subscription.expiresAt;

  return (
    <Card
      className={
        entitled
          ? status === "TRIAL"
            ? "border-brand-yellow/40 bg-brand-yellow/5"
            : undefined
          : "border-destructive/40 bg-destructive/5"
      }
    >
      <CardContent className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <div
            aria-hidden
            className={
              entitled
                ? "flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-yellow/20 text-brand-yellow-foreground dark:text-brand-yellow"
                : "flex size-10 shrink-0 items-center justify-center rounded-xl bg-destructive/10 text-destructive"
            }
          >
            {entitled ? (
              <CalendarClock className="size-5" />
            ) : (
              <CircleAlert className="size-5" />
            )}
          </div>
          <div className="min-w-0">
            <p className="font-heading text-lg leading-tight font-semibold">
              {headline(subscription)}
            </p>
            <p className="mt-1 max-w-prose text-sm text-muted-foreground">
              {subtitle(subscription)}
            </p>
            {deadline ? (
              <p className="mt-2 text-xs text-muted-foreground">
                {entitled ? "Renews or ends" : "Ended"}{" "}
                <span className="font-medium text-foreground">
                  {formatDateTime(deadline)}
                </span>
              </p>
            ) : null}
          </div>
        </div>

        {entitled ? (
          <div className="text-end">
            <p className="font-heading text-3xl leading-none font-semibold tabular-nums">
              {daysRemaining}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {daysRemaining === 1 ? "day left" : "days left"}
            </p>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

function headline(subscription: Subscription): string {
  switch (subscription.status) {
    case "TRIAL":
      return "You're on the free trial";
    case "ACTIVE":
      return "Your PRO subscription is active";
    case "SUSPENDED":
      return "This subscription is suspended";
    default:
      return subscription.trialGranted
        ? "Your subscription has expired"
        : "This restaurant needs a subscription";
  }
}

function subtitle(subscription: Subscription): string {
  switch (subscription.status) {
    case "TRIAL":
      return "Everything is switched on. Subscribe before the trial ends to keep serving without interruption.";
    case "ACTIVE":
      return "Orders, menu and dashboards are all available.";
    case "SUSPENDED":
      return "Access is paused by the platform. Your data is untouched — contact support to sort it out.";
    default:
      return subscription.trialGranted
        ? "Your menu, orders and history are all still here. Send a payment to switch service back on."
        : "This business has already used its one free trial. Subscribe to PRO to start serving.";
  }
}

/** The price list and the official EDahabia instructions, shown verbatim
 * — these strings are the whole payment integration. */
function PlanPanel({
  plan,
  subscription,
}: {
  plan: Plan;
  subscription: Subscription;
}) {
  async function copyAccountNumber() {
    try {
      await navigator.clipboard.writeText(plan.instructions.accountNumber);
      toast.success("Account number copied");
    } catch {
      toast.error("Couldn't copy — select the number and copy it manually.");
    }
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="size-4 text-primary" />
              PRO plan
            </CardTitle>
            <CardDescription>
              One plan, everything included — QR menu, orders, kitchen and
              analytics.
            </CardDescription>
          </div>
          <Badge className="bg-brand-yellow text-brand-yellow-foreground">
            PRO
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <div className="flex items-baseline gap-2">
          <span className="font-heading text-3xl font-semibold tabular-nums">
            {formatMoney(plan.price, plan.currency)}
          </span>
          <span className="text-sm text-muted-foreground">
            / {plan.periodMonths === 1 ? "month" : `${plan.periodMonths} months`}
          </span>
        </div>

        <Separator />

        <div>
          <p className="text-sm font-medium">How to pay by EDahabia</p>
          <ol className="mt-2 flex list-decimal flex-col gap-1.5 ps-4 text-sm text-muted-foreground">
            <li>
              Transfer{" "}
              <span className="font-medium text-foreground">
                {formatMoney(subscription.amountDue, subscription.currency)}
              </span>{" "}
              to the account below from your EDahabia card.
            </li>
            <li>Photograph or screenshot the receipt.</li>
            <li>Upload it here with the transaction number, if you have one.</li>
            <li>
              We check it by hand and switch your subscription on — an upload
              alone doesn&apos;t activate anything.
            </li>
          </ol>
        </div>

        <div className="rounded-lg border bg-muted/40 p-3">
          <dl className="flex flex-col gap-2 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <dt className="text-muted-foreground">Account name</dt>
              <dd className="font-medium">{plan.instructions.accountName}</dd>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <dt className="text-muted-foreground">Account number</dt>
              <dd className="flex items-center gap-2">
                <span className="font-mono text-sm font-medium tabular-nums">
                  {plan.instructions.accountNumber}
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={copyAccountNumber}
                  aria-label="Copy account number"
                >
                  <Copy className="size-3.5" />
                </Button>
              </dd>
            </div>
          </dl>
          {plan.instructions.notes ? (
            <p className="mt-3 border-t pt-3 text-xs text-muted-foreground">
              {plan.instructions.notes}
            </p>
          ) : null}
          {plan.instructions.supportContact ? (
            <p className="mt-2 text-xs text-muted-foreground">
              Problem with a payment? {plan.instructions.supportContact}
            </p>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}

/**
 * Upload a receipt.
 *
 * Note what this form does not contain: no amount, no plan picker, no
 * "mark as paid". The amount is the plan's and is decided server-side,
 * and the payment is created awaiting review no matter what is sent — so
 * there is nothing here for a client to lie about.
 */
function SubmitPaymentPanel({
  subscription,
  onSubmitted,
}: {
  subscription: Subscription;
  onSubmitted: () => void;
}) {
  const { token } = useAuth();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [reference, setReference] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const pending = subscription.pendingPayment;
  const rejected =
    subscription.latestPayment?.status === "REJECTED"
      ? subscription.latestPayment
      : null;

  function pick(selected: File | undefined) {
    setError(null);
    if (!selected) return;

    // Checked here too, purely so a 6 MB photo fails instantly instead of
    // after uploading all 6 MB of it. The API re-checks regardless.
    if (selected.size > MAX_RECEIPT_BYTES) {
      setError(
        `That image is ${(selected.size / 1024 / 1024).toFixed(1)} MB. The limit is ${MAX_RECEIPT_BYTES / 1024 / 1024} MB.`,
      );
      return;
    }

    setFile(selected);
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!token || !file) return;

    setError(null);
    setIsSubmitting(true);
    try {
      await subscriptionsApi.submitPayment(
        file,
        reference.trim() || undefined,
        token,
      );
      toast.success("Receipt sent — we'll review it shortly");
      setFile(null);
      setReference("");
      if (inputRef.current) {
        inputRef.current.value = "";
      }
      onSubmitted();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Couldn't send that receipt.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <CreditCard className="size-4 text-primary" />
          Send a payment receipt
        </CardTitle>
        <CardDescription>
          A receipt is evidence, not a payment — your subscription starts when
          an administrator approves it.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {rejected?.rejectionReason ? (
          <Alert variant="destructive">
            <CircleAlert />
            <AlertTitle>Your last receipt was rejected</AlertTitle>
            <AlertDescription>
              {rejected.rejectionReason} You can send a new one below.
            </AlertDescription>
          </Alert>
        ) : null}

        {pending ? (
          <Alert>
            <BadgeCheck />
            <AlertTitle>Receipt received — awaiting review</AlertTitle>
            <AlertDescription>
              Sent {formatDateTime(pending.submittedAt)}
              {pending.transactionReference
                ? ` · reference ${pending.transactionReference}`
                : ""}
              . You&apos;ll be able to send another one if it&apos;s rejected.
            </AlertDescription>
          </Alert>
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="receipt">Receipt image</Label>
              <Input
                id="receipt"
                ref={inputRef}
                type="file"
                required
                accept={ACCEPTED_RECEIPT_TYPES.join(",")}
                onChange={(event) => pick(event.target.files?.[0])}
              />
              <p className="text-xs text-muted-foreground">
                PNG, JPEG or WebP, up to {MAX_RECEIPT_BYTES / 1024 / 1024} MB.
                Only you and the platform administrators can see it.
              </p>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="reference">
                Transaction reference{" "}
                <span className="font-normal text-muted-foreground">
                  (optional)
                </span>
              </Label>
              <Input
                id="reference"
                maxLength={64}
                value={reference}
                onChange={(event) => setReference(event.target.value)}
                placeholder="e.g. EDH-84213097"
              />
            </div>

            <div className="rounded-lg border bg-muted/40 px-3 py-2 text-sm">
              <span className="text-muted-foreground">Amount due</span>{" "}
              <span className="float-end font-medium tabular-nums">
                {formatMoney(subscription.amountDue, subscription.currency)}
              </span>
            </div>

            {error ? (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            ) : null}

            <Button type="submit" disabled={isSubmitting || !file}>
              {isSubmitting ? (
                <Loader2 className="animate-spin" />
              ) : (
                <>
                  <Upload />
                  Send receipt
                </>
              )}
            </Button>
          </form>
        )}
      </CardContent>
    </Card>
  );
}

function PaymentHistory({
  payments,
  isLoading,
  currency,
}: {
  payments: Payment[];
  isLoading: boolean;
  currency: string;
}) {
  const { token } = useAuth();
  const [viewing, setViewing] = useState<Payment | null>(null);

  const loadProof = useCallback(
    () => subscriptionsApi.proofUrl((viewing as Payment).id, token as string),
    [viewing, token],
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Receipt className="size-4 text-primary" />
          Payment history
        </CardTitle>
        <CardDescription>
          Every receipt you&apos;ve sent, and what happened to it.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            Loading…
          </p>
        ) : payments.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            No payments yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Sent</TableHead>
                  <TableHead>Amount</TableHead>
                  <TableHead>Reference</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-end">Receipt</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {payments.map((payment) => (
                  <TableRow key={payment.id}>
                    <TableCell className="whitespace-nowrap">
                      {formatDateTime(payment.submittedAt)}
                    </TableCell>
                    <TableCell className="tabular-nums">
                      {formatMoney(payment.amount, payment.currency || currency)}
                    </TableCell>
                    <TableCell className="font-mono text-xs">
                      {payment.transactionReference ?? "—"}
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-col gap-1">
                        <PaymentStatusBadge status={payment.status} />
                        {payment.rejectionReason ? (
                          <span className="max-w-64 text-xs text-muted-foreground">
                            {payment.rejectionReason}
                          </span>
                        ) : null}
                      </div>
                    </TableCell>
                    <TableCell className="text-end">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setViewing(payment)}
                      >
                        View
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>

      {viewing ? (
        <PaymentProofDialog
          open
          onOpenChange={(open) => {
            if (!open) setViewing(null);
          }}
          title="Payment receipt"
          description={`Sent ${formatDateTime(viewing.submittedAt)}`}
          load={loadProof}
        />
      ) : null}
    </Card>
  );
}
