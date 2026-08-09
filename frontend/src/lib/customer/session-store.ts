import type { QrScanResult } from "@/lib/api/types";

const STORAGE_KEY = "restaurant_saas.customer_context";

/**
 * Purely a display cache (restaurant name/currency/table label), saved
 * client-side right after a successful QR scan so /menu, /cart, and
 * /orders don't need to re-scan to know what to render. This is NOT the
 * auth boundary — that's the separate HttpOnly customer_session cookie
 * the backend set at the same time, which JS can't read and every API
 * call is actually scoped by. If this cache is missing, stale, or
 * tampered with, the worst case is a page showing a generic label; it
 * can't grant access to another table's cart or orders.
 */
export function saveCustomerContext(context: QrScanResult): void {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(context));
}

export function loadCustomerContext(): QrScanResult | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as QrScanResult) : null;
  } catch {
    return null;
  }
}
