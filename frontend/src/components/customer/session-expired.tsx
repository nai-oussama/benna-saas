"use client";

import { QrCode } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { useT } from "@/lib/i18n/i18n-provider";

/**
 * Shown whenever an API call 401s because there's no valid (or an
 * expired) customer_session cookie — the customer landed on a page like
 * /menu or /cart without having scanned a table's QR code recently.
 * There's no client-side recovery here and so deliberately no action
 * button: a new session can only be established by scanning again.
 */
export function SessionExpiredState() {
  const t = useT();

  return (
    <div className="flex flex-1 items-center justify-center p-4">
      <EmptyState
        icon={QrCode}
        title={t.customer.sessionExpired.title}
        description={t.customer.sessionExpired.description}
        className="w-full"
      />
    </div>
  );
}
