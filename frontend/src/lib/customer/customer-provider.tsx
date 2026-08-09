"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { cartApi } from "@/lib/api/cart";
import type { CartSummary, QrScanResult } from "@/lib/api/types";
import { useAsync } from "@/lib/hooks/use-async";
import { loadCustomerContext } from "./session-store";

interface CustomerContextValue {
  /** Display-only restaurant/table info cached at scan time — null until
   * the client-side localStorage read completes, and possibly always
   * null if the customer landed here without going through /t/:qrToken
   * (e.g. a bookmarked link) even though their session cookie is valid. */
  restaurant: QrScanResult["restaurant"] | null;
  table: QrScanResult["table"] | null;
  cart: CartSummary | null;
  isCartLoading: boolean;
  isCartSessionExpired: boolean;
  refreshCart: () => void;
}

const CustomerContext = createContext<CustomerContextValue | null>(null);

export function CustomerProvider({ children }: { children: React.ReactNode }) {
  const [scanContext, setScanContext] = useState<QrScanResult | null>(null);

  useEffect(() => {
    // localStorage isn't available during SSR, so this display cache can
    // only be read client-side after mount — see session-store.ts. It's
    // not the auth boundary (the HttpOnly session cookie is), so a brief
    // render with restaurant/table still null is harmless.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setScanContext(loadCustomerContext());
  }, []);

  const fetchCart = useCallback(() => cartApi.get(), []);
  const {
    data: cart,
    isLoading: isCartLoading,
    errorStatusCode,
    refetch: refreshCart,
  } = useAsync(fetchCart);

  const value = useMemo(
    () => ({
      restaurant: scanContext?.restaurant ?? null,
      table: scanContext?.table ?? null,
      cart,
      isCartLoading,
      isCartSessionExpired: errorStatusCode === 401,
      refreshCart,
    }),
    [scanContext, cart, isCartLoading, errorStatusCode, refreshCart],
  );

  return (
    <CustomerContext.Provider value={value}>
      {children}
    </CustomerContext.Provider>
  );
}

export function useCustomer(): CustomerContextValue {
  const ctx = useContext(CustomerContext);
  if (!ctx) {
    throw new Error("useCustomer must be used within a CustomerProvider");
  }
  return ctx;
}
