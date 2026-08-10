"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, TriangleAlert } from "lucide-react";
import { qrApi } from "@/lib/api/qr";
import { ApiError } from "@/lib/api/client";
import { saveCustomerContext } from "@/lib/customer/session-store";

export function QrScanClient({ qrToken }: { qrToken: string }) {
  const router = useRouter();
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
        setError(
          err instanceof ApiError
            ? err.message
            : "Couldn't reach the restaurant. Check your connection and try again.",
        );
      });

    return () => {
      cancelled = true;
    };
  }, [qrToken, router]);

  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 px-6 py-24 text-center">
      {error ? (
        <>
          <div className="flex size-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
            <TriangleAlert className="size-6" />
          </div>
          <div>
            <p className="font-medium">Can&apos;t open this menu</p>
            <p className="mt-1 max-w-xs text-sm text-muted-foreground">
              {error}
            </p>
          </div>
        </>
      ) : (
        <div role="status" aria-busy="true" className="flex flex-col items-center gap-4">
          <Loader2 aria-hidden className="size-8 animate-spin text-muted-foreground" />
          <p className="text-sm text-muted-foreground">Opening the menu…</p>
        </div>
      )}
    </div>
  );
}
