"use client";

import { useCallback, useState } from "react";
import {
  Ban,
  Check,
  CircleAlert,
  Eye,
  Inbox,
  Loader2,
  PlayCircle,
  Receipt,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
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
import { EmptyState } from "@/components/shared/empty-state";
import { TableSkeleton } from "@/components/shared/loading-skeletons";
import { ApiError } from "@/lib/api/client";
import { adminBillingApi } from "@/lib/api/subscriptions";
import type { AdminPayment, AdminSubscription } from "@/lib/api/types";
import { useAuth } from "@/lib/auth/auth-context";
import { RoleGate } from "@/lib/auth/require-auth";
import { formatDateTime, formatMoney } from "@/lib/format";
import { useAsync } from "@/lib/hooks/use-async";

/**
 * Platform payment review: the queue of receipts waiting on a human, the
 * evidence behind each, and the two decisions.
 *
 * This page is the *only* way a subscription becomes active. The API
 * enforces that with @Roles(SYSTEM_ADMIN) on every route it calls — what
 * follows is the interface to it, not the control.
 */
export default function AdminPaymentsPage() {
  return (
    <RoleGate roles={["SYSTEM_ADMIN"]}>
      <AdminPaymentsContent />
    </RoleGate>
  );
}

function AdminPaymentsContent() {
  const { token } = useAuth();

  const fetchPending = useCallback(
    () => adminBillingApi.payments(token as string, "PENDING"),
    [token],
  );
  const fetchAll = useCallback(
    () => adminBillingApi.payments(token as string),
    [token],
  );
  const fetchSubscriptions = useCallback(
    () => adminBillingApi.subscriptions(token as string),
    [token],
  );

  const pending = useAsync<AdminPayment[]>(fetchPending);
  const all = useAsync<AdminPayment[]>(fetchAll);
  const subscriptions = useAsync<AdminSubscription[]>(fetchSubscriptions);

  const refreshAll = useCallback(() => {
    pending.refetch();
    all.refetch();
    subscriptions.refetch();
  }, [pending, all, subscriptions]);

  return (
    <div>
      <PageHeader
        title="Payments & subscriptions"
        description="Review EDahabia receipts and see where every restaurant's subscription stands."
      />

      <Tabs defaultValue="pending">
        <TabsList>
          <TabsTrigger value="pending">
            Awaiting review
            {pending.data && pending.data.length > 0 ? (
              <span className="ms-1.5 rounded-full bg-brand-yellow px-1.5 text-xs font-semibold text-brand-yellow-foreground tabular-nums">
                {pending.data.length}
              </span>
            ) : null}
          </TabsTrigger>
          <TabsTrigger value="history">All payments</TabsTrigger>
          <TabsTrigger value="subscriptions">Subscriptions</TabsTrigger>
        </TabsList>

        <TabsContent value="pending" className="mt-5">
          <PaymentsTable
            payments={pending.data ?? []}
            isLoading={pending.isLoading}
            error={pending.error}
            emptyTitle="Nothing to review"
            emptyDescription="Receipts submitted by restaurant owners land here."
            reviewable
            onReviewed={refreshAll}
          />
        </TabsContent>

        <TabsContent value="history" className="mt-5">
          <PaymentsTable
            payments={all.data ?? []}
            isLoading={all.isLoading}
            error={all.error}
            emptyTitle="No payments yet"
            emptyDescription="Every receipt ever submitted will be listed here."
            reviewable={false}
            onReviewed={refreshAll}
          />
        </TabsContent>

        <TabsContent value="subscriptions" className="mt-5">
          <SubscriptionsTable
            subscriptions={subscriptions.data ?? []}
            isLoading={subscriptions.isLoading}
            error={subscriptions.error}
            onChanged={refreshAll}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function PaymentsTable({
  payments,
  isLoading,
  error,
  emptyTitle,
  emptyDescription,
  reviewable,
  onReviewed,
}: {
  payments: AdminPayment[];
  isLoading: boolean;
  error: string | null;
  emptyTitle: string;
  emptyDescription: string;
  reviewable: boolean;
  onReviewed: () => void;
}) {
  const { token } = useAuth();
  const [viewing, setViewing] = useState<AdminPayment | null>(null);
  const [rejecting, setRejecting] = useState<AdminPayment | null>(null);
  const [approvingId, setApprovingId] = useState<string | null>(null);

  const loadProof = useCallback(
    () => adminBillingApi.proofUrl((viewing as AdminPayment).id, token as string),
    [viewing, token],
  );

  async function approve(payment: AdminPayment) {
    if (!token) return;
    setApprovingId(payment.id);
    try {
      await adminBillingApi.approve(payment.id, token);
      toast.success(`${payment.restaurant.name} is now active`);
      onReviewed();
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : "Couldn't approve that payment.",
      );
    } finally {
      setApprovingId(null);
    }
  }

  if (isLoading) {
    return <TableSkeleton />;
  }

  if (error) {
    return (
      <Alert variant="destructive">
        <CircleAlert />
        <AlertDescription>{error}</AlertDescription>
      </Alert>
    );
  }

  if (payments.length === 0) {
    return (
      <EmptyState
        icon={Inbox}
        title={emptyTitle}
        description={emptyDescription}
      />
    );
  }

  return (
    <Card>
      <CardContent className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Restaurant</TableHead>
              <TableHead>Sent</TableHead>
              <TableHead>Amount</TableHead>
              <TableHead>Reference</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-end">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {payments.map((payment) => (
              <TableRow key={payment.id}>
                <TableCell>
                  <div className="min-w-0">
                    <p className="truncate font-medium">
                      {payment.restaurant.name}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      {payment.submittedBy?.email ??
                        payment.restaurant.phone ??
                        "—"}
                    </p>
                  </div>
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  {formatDateTime(payment.submittedAt)}
                </TableCell>
                <TableCell className="tabular-nums">
                  {formatMoney(payment.amount, payment.currency)}
                </TableCell>
                <TableCell className="font-mono text-xs">
                  {payment.transactionReference ?? "—"}
                </TableCell>
                <TableCell>
                  <div className="flex flex-col gap-1">
                    <PaymentStatusBadge status={payment.status} />
                    {payment.reviewedBy ? (
                      <span className="text-xs text-muted-foreground">
                        by {payment.reviewedBy.name}
                      </span>
                    ) : null}
                    {payment.rejectionReason ? (
                      <span className="max-w-56 text-xs text-muted-foreground">
                        {payment.rejectionReason}
                      </span>
                    ) : null}
                  </div>
                </TableCell>
                <TableCell>
                  <div className="flex flex-wrap justify-end gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setViewing(payment)}
                    >
                      <Eye />
                      Receipt
                    </Button>
                    {reviewable && payment.status === "PENDING" ? (
                      <>
                        <Button
                          size="sm"
                          onClick={() => approve(payment)}
                          disabled={approvingId === payment.id}
                        >
                          {approvingId === payment.id ? (
                            <Loader2 className="animate-spin" />
                          ) : (
                            <Check />
                          )}
                          Approve
                        </Button>
                        <Button
                          size="sm"
                          variant="destructive"
                          onClick={() => setRejecting(payment)}
                        >
                          <X />
                          Reject
                        </Button>
                      </>
                    ) : null}
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>

      {viewing ? (
        <PaymentProofDialog
          open
          onOpenChange={(open) => {
            if (!open) setViewing(null);
          }}
          title={`Receipt — ${viewing.restaurant.name}`}
          description={`${formatMoney(viewing.amount, viewing.currency)} · sent ${formatDateTime(viewing.submittedAt)}`}
          load={loadProof}
        />
      ) : null}

      {rejecting ? (
        <RejectDialog
          payment={rejecting}
          onClose={() => setRejecting(null)}
          onRejected={() => {
            setRejecting(null);
            onReviewed();
          }}
        />
      ) : null}
    </Card>
  );
}

/**
 * Rejection asks for a reason and will not proceed without one — the
 * API refuses a short one anyway, and the Owner has nothing to act on
 * without it.
 */
function RejectDialog({
  payment,
  onClose,
  onRejected,
}: {
  payment: AdminPayment;
  onClose: () => void;
  onRejected: () => void;
}) {
  const { token } = useAuth();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!token) return;

    setError(null);
    setIsSaving(true);
    try {
      await adminBillingApi.reject(payment.id, reason.trim(), token);
      toast.success("Payment rejected — the owner can send a new receipt");
      onRejected();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Couldn't reject that payment.",
      );
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Reject this payment</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="reject-reason">
              Reason — {payment.restaurant.name} will read this
            </Label>
            <Textarea
              id="reject-reason"
              required
              minLength={5}
              maxLength={500}
              rows={3}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="e.g. The receipt is unreadable — please send a clearer photo."
            />
          </div>
          {error ? (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="destructive" disabled={isSaving}>
              {isSaving ? <Loader2 className="animate-spin" /> : "Reject payment"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function SubscriptionsTable({
  subscriptions,
  isLoading,
  error,
  onChanged,
}: {
  subscriptions: AdminSubscription[];
  isLoading: boolean;
  error: string | null;
  onChanged: () => void;
}) {
  const { token } = useAuth();
  const [busyId, setBusyId] = useState<string | null>(null);

  async function toggleSuspension(row: AdminSubscription) {
    if (!token) return;
    setBusyId(row.restaurantId);
    try {
      if (row.status === "SUSPENDED") {
        await adminBillingApi.reinstate(row.restaurantId, undefined, token);
        toast.success(`${row.restaurantName} reinstated`);
      } else {
        await adminBillingApi.suspend(row.restaurantId, undefined, token);
        toast.success(`${row.restaurantName} suspended`);
      }
      onChanged();
    } catch (err) {
      toast.error(
        err instanceof ApiError
          ? err.message
          : "Couldn't change that subscription.",
      );
    } finally {
      setBusyId(null);
    }
  }

  if (isLoading) {
    return <TableSkeleton />;
  }

  if (error) {
    return (
      <Alert variant="destructive">
        <CircleAlert />
        <AlertDescription>{error}</AlertDescription>
      </Alert>
    );
  }

  if (subscriptions.length === 0) {
    return (
      <EmptyState
        icon={Receipt}
        title="No restaurants yet"
        description="Subscriptions appear here as restaurants are created."
      />
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Every restaurant</CardTitle>
        <CardDescription>
          Suspending switches a restaurant off regardless of its dates; its data
          is untouched either way.
        </CardDescription>
      </CardHeader>
      <CardContent className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Restaurant</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Days left</TableHead>
              <TableHead>Trial ends</TableHead>
              <TableHead>Paid until</TableHead>
              <TableHead className="text-end">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {subscriptions.map((row) => (
              <TableRow key={row.restaurantId}>
                <TableCell>
                  <div className="min-w-0">
                    <p className="truncate font-medium">{row.restaurantName}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {row.phone ?? "—"}
                      {row.pendingPayments > 0
                        ? ` · ${row.pendingPayments} awaiting review`
                        : ""}
                    </p>
                  </div>
                </TableCell>
                <TableCell>
                  <SubscriptionStatusBadge status={row.status} />
                </TableCell>
                <TableCell className="tabular-nums">
                  {row.entitled ? row.daysRemaining : "—"}
                </TableCell>
                <TableCell className="whitespace-nowrap text-sm text-muted-foreground">
                  {row.trialEndsAt ? formatDateTime(row.trialEndsAt) : "—"}
                </TableCell>
                <TableCell className="whitespace-nowrap text-sm text-muted-foreground">
                  {row.expiresAt ? formatDateTime(row.expiresAt) : "—"}
                </TableCell>
                <TableCell className="text-end">
                  <Button
                    size="sm"
                    variant={row.status === "SUSPENDED" ? "outline" : "ghost"}
                    disabled={busyId === row.restaurantId}
                    onClick={() => toggleSuspension(row)}
                  >
                    {busyId === row.restaurantId ? (
                      <Loader2 className="animate-spin" />
                    ) : row.status === "SUSPENDED" ? (
                      <PlayCircle />
                    ) : (
                      <Ban />
                    )}
                    {row.status === "SUSPENDED" ? "Reinstate" : "Suspend"}
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
