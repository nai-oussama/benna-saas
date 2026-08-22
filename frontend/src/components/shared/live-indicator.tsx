"use client";

import { Wifi, WifiOff } from "lucide-react";
import { useOptionalT } from "@/lib/i18n/i18n-provider";

/**
 * Socket connection state for the realtime views (kitchen queue, customer
 * order status). Green is used here as a *status* colour rather than a
 * brand one — it always ships with both an icon and a text label, so the
 * state is never conveyed by colour alone.
 */
export function LiveIndicator({ isConnected }: { isConnected: boolean }) {
  const t = useOptionalT();

  return (
    <span
      role="status"
      aria-live="polite"
      className="flex items-center gap-1.5 text-xs text-muted-foreground"
    >
      {isConnected ? (
        <>
          <Wifi className="size-3.5 text-emerald-600 dark:text-emerald-400" />
          {t.shared.live}
        </>
      ) : (
        <>
          <WifiOff className="size-3.5" />
          {t.shared.connecting}
        </>
      )}
    </span>
  );
}
