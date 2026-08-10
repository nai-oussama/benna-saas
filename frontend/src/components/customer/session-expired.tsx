import { QrCode } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";

/**
 * Shown whenever an API call 401s because there's no valid (or an
 * expired) customer_session cookie — the customer landed on a page like
 * /menu or /cart without having scanned a table's QR code recently.
 * There's no client-side recovery here and so deliberately no action
 * button: a new session can only be established by scanning again.
 */
export function SessionExpiredState() {
  return (
    <div className="flex flex-1 items-center justify-center p-4">
      <EmptyState
        icon={QrCode}
        title="No active session"
        description="Please scan the QR code on your table to start (or continue) an order."
        className="w-full"
      />
    </div>
  );
}
