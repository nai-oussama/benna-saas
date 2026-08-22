"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, TriangleAlert } from "lucide-react";
import { qrApi } from "@/lib/api/qr";
import { ApiError, isSubscriptionRequired } from "@/lib/api/client";
import { saveCustomerContext } from "@/lib/customer/session-store";
import { useT } from "@/lib/i18n/i18n-provider";

export function QrScanClient({ qrToken }: { qrToken: string }) {
  const router = useRouter();
  const t = useT();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    qrApi
      .scan(qrToken)
      .then((result) => {
        if (cancelled) return;
        saveCustomerContext(result);
        router.replace("/menu");
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        // A lapsed subscription (402) gets its own localized line
        // rather than the API's English sentence: this screen is the
        // one part of the product a diner sees in their own language,
        // and "the restaurant hasn't paid" is not their problem to
        // read about.
        setError(
          isSubscriptionRequired(err)
            ? t.customer.qrScan.notServing
            : err instanceof ApiError
              ? err.message
              : t.customer.qrScan.unreachable,
        );
      });

    return () => {
      cancelled = true;
    };
  }, [qrToken, router, t]);

  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 px-6 py-24 text-center">
      {error ? (
        <>
          <div className="flex size-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
            <TriangleAlert className="size-6" />
          </div>
          <div>
            <p className="font-medium">{t.customer.qrScan.cantOpen}</p>
            <p className="mt-1 max-w-xs text-sm text-muted-foreground">
              {error}
            </p>
          </div>
        </>
      ) : (
        <div role="status" aria-busy="true" className="flex flex-col items-center gap-4">
          <Loader2 aria-hidden className="size-8 animate-spin text-muted-foreground" />
          <p className="text-sm text-muted-foreground">
            {t.customer.qrScan.opening}
          </p>
        </div>
      )}
    </div>
  );
}
