import { api, ApiError } from "./client";
import type {
  AdminPayment,
  AdminSubscription,
  Payment,
  PaymentStatus,
  Plan,
  Subscription,
  SubscriptionEvent,
} from "./types";

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3000/api/v1";

/** What the API will accept as a receipt, mirroring the backend's
 * byte-signature check — used for the file picker's `accept` list so the
 * OS dialog greys out what would be rejected anyway. */
export const ACCEPTED_RECEIPT_TYPES = ["image/png", "image/jpeg", "image/webp"];

export const MAX_RECEIPT_BYTES = 5 * 1024 * 1024;

export const subscriptionsApi = {
  /** The PRO plan and the official EDahabia instructions. */
  plan: (token: string) => api.get<Plan>("/subscriptions/plan", token),
  /** This Owner's subscription. Scoped by the token — there is no
   * restaurant id to pass, and no way to ask about another one. */
  mine: (token: string) => api.get<Subscription>("/subscriptions/me", token),
  payments: (token: string) =>
    api.get<Payment[]>("/subscriptions/payments", token),
  history: (token: string) =>
    api.get<SubscriptionEvent[]>("/subscriptions/history", token),
  submitPayment: (
    file: File,
    transactionReference: string | undefined,
    token: string,
  ) => submitPayment(file, transactionReference, token),
  /** The Owner's own receipt, as a blob URL for an <img>. Never a plain
   * link: the file is only served to an authorized caller, so it has to
   * be fetched with the token and held in memory. */
  proofUrl: (paymentId: string, token: string) =>
    fetchProof(`/subscriptions/payments/${paymentId}/proof`, token),
};

export const adminBillingApi = {
  payments: (token: string, status?: PaymentStatus) =>
    api.get<AdminPayment[]>(
      status ? `/admin/payments?status=${status}` : "/admin/payments",
      token,
    ),
  payment: (id: string, token: string) =>
    api.get<AdminPayment>(`/admin/payments/${id}`, token),
  approve: (id: string, token: string) =>
    api.post<AdminPayment>(`/admin/payments/${id}/approve`, undefined, token),
  reject: (id: string, reason: string, token: string) =>
    api.post<AdminPayment>(`/admin/payments/${id}/reject`, { reason }, token),
  subscriptions: (token: string) =>
    api.get<AdminSubscription[]>("/admin/subscriptions", token),
  history: (restaurantId: string, token: string) =>
    api.get<SubscriptionEvent[]>(
      `/admin/subscriptions/${restaurantId}/history`,
      token,
    ),
  suspend: (restaurantId: string, reason: string | undefined, token: string) =>
    api.post<AdminSubscription>(
      `/admin/subscriptions/${restaurantId}/suspend`,
      reason ? { reason } : {},
      token,
    ),
  reinstate: (restaurantId: string, reason: string | undefined, token: string) =>
    api.post<AdminSubscription>(
      `/admin/subscriptions/${restaurantId}/reinstate`,
      reason ? { reason } : {},
      token,
    ),
  proofUrl: (paymentId: string, token: string) =>
    fetchProof(`/admin/payments/${paymentId}/proof`, token),
};

/**
 * Deliberately not routed through `api.post`, for the same reason as
 * uploadImage: that helper sets Content-Type and JSON.stringifies the
 * body, and a multipart upload needs the browser to set the header
 * itself, boundary and all.
 *
 * Note what is *not* in this body: no amount, no currency, no status.
 * The backend prices the payment from the plan and creates it PENDING;
 * sending any of those fields is rejected outright rather than ignored.
 */
async function submitPayment(
  file: File,
  transactionReference: string | undefined,
  token: string,
): Promise<Payment> {
  const body = new FormData();
  body.append("file", file);

  if (transactionReference) {
    body.append("transactionReference", transactionReference);
  }

  const response = await fetch(`${API_BASE_URL}/subscriptions/payments`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body,
    credentials: "include",
  });

  const json = (await response.json().catch(() => null)) as unknown;

  if (!response.ok) {
    const errorBody = json as {
      message?: string | string[];
      error?: string;
    } | null;
    const rawMessage = errorBody?.message ?? response.statusText;
    throw new ApiError(
      response.status,
      Array.isArray(rawMessage) ? rawMessage.join(", ") : rawMessage,
      errorBody?.error ?? "PaymentSubmissionFailed",
    );
  }

  if (json !== null && typeof json === "object" && "data" in json) {
    return (json as { data: Payment }).data;
  }
  return json as Payment;
}

/**
 * Fetches a receipt with the caller's token and hands back an object URL
 * for it.
 *
 * A receipt has no public URL by design (see the backend's
 * PaymentProofsService), so `<img src="/uploads/…">` is not an option
 * here and never should be: the bytes are authorized per request, held
 * in memory for as long as the dialog is open, and revoked when it
 * closes. Callers own the returned URL and must call
 * `URL.revokeObjectURL` on it.
 */
async function fetchProof(path: string, token: string): Promise<string> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
    credentials: "include",
  });

  if (!response.ok) {
    throw new ApiError(
      response.status,
      response.status === 404
        ? "This receipt is no longer available."
        : "Could not load the receipt.",
      "ProofUnavailable",
    );
  }

  return URL.createObjectURL(await response.blob());
}
