import { QrCode } from "lucide-react";

/**
 * Shown whenever an API call 401s because there's no valid (or an
 * expired) customer_session cookie — the customer landed on a page like
 * /menu or /cart without having scanned a table's QR code recently.
 * There's no client-side recovery here: a new session can only be
 * established by scanning again.
 */
export function SessionExpiredState() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-24 text-center">
      <div className="flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <QrCode className="size-6" />
      </div>
      <div>
        <p className="font-medium">No active session</p>
        <p className="mt-1 max-w-xs text-sm text-muted-foreground">
          Please scan the QR code on your table to start (or continue) an
          order.
        </p>
      </div>
    </div>
  );
}
