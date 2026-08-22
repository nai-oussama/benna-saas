import { Payment, PaymentMethod, PaymentStatus } from '@prisma/client';

/**
 * A payment as any client is allowed to see it.
 *
 * Two things are deliberately absent. The stored proof *filename* never
 * leaves the server: it is a storage reference, and publishing it would
 * invite exactly the "just fetch the file directly" shortcut the private
 * directory exists to prevent — clients ask for the receipt by payment
 * id, through an endpoint that checks who they are. And there is no URL
 * field for the same reason; `hasProof` is all a UI needs to decide
 * whether to render the viewer.
 *
 * `amount` is a string because it is a Prisma Decimal, and every other
 * money value in this API (order totals, item prices) is serialized the
 * same way — a float would be the one place currency could quietly lose
 * a centime.
 */
export interface PaymentView {
  id: string;
  restaurantId: string;
  subscriptionId: string;
  amount: string;
  currency: string;
  method: PaymentMethod;
  status: PaymentStatus;
  periodMonths: number;
  transactionReference: string | null;
  hasProof: boolean;
  proofMimeType: string;
  proofBytes: number;
  submittedAt: Date;
  reviewedAt: Date | null;
  rejectionReason: string | null;
}

/** The same payment, plus who was involved — for the admin queue, where
 * naming the restaurant and the reviewer is the whole job. */
export interface AdminPaymentView extends PaymentView {
  restaurant: { id: string; name: string; phone: string | null };
  submittedBy: { id: string; name: string; email: string } | null;
  reviewedBy: { id: string; name: string; email: string } | null;
}

type PaymentWithParties = Payment & {
  restaurant?: { id: string; name: string; phone: string | null } | null;
  submittedBy?: { id: string; name: string; email: string } | null;
  reviewedBy?: { id: string; name: string; email: string } | null;
};

export function toPaymentView(payment: Payment): PaymentView {
  return {
    id: payment.id,
    restaurantId: payment.restaurantId,
    subscriptionId: payment.subscriptionId,
    amount: payment.amount.toString(),
    currency: payment.currency,
    method: payment.method,
    status: payment.status,
    periodMonths: payment.periodMonths,
    transactionReference: payment.transactionReference,
    hasProof: payment.proofFileName.length > 0,
    proofMimeType: payment.proofMimeType,
    proofBytes: payment.proofBytes,
    submittedAt: payment.submittedAt,
    reviewedAt: payment.reviewedAt,
    rejectionReason: payment.rejectionReason,
  };
}

export function toAdminPaymentView(
  payment: PaymentWithParties,
): AdminPaymentView {
  return {
    ...toPaymentView(payment),
    restaurant: payment.restaurant ?? {
      id: payment.restaurantId,
      name: '',
      phone: null,
    },
    submittedBy: payment.submittedBy ?? null,
    reviewedBy: payment.reviewedBy ?? null,
  };
}
