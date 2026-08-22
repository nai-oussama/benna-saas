"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { FileWarning, Loader2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ApiError } from "@/lib/api/client";

/**
 * Shows a payment receipt.
 *
 * The receipt has no public URL — the backend keeps it outside the
 * statically-served uploads directory and hands it over only to a caller
 * it has authorized (the Owner it belongs to, or a platform admin). So
 * this cannot be a plain `<img src>`: the bytes are fetched with the
 * bearer token, turned into an object URL for as long as the dialog is
 * open, and revoked on close. Nothing about the file survives the dialog,
 * and no link to it can be copied out of the page.
 *
 * `load` is passed in rather than the payment id plus a flag, so the same
 * dialog serves the Owner's route and the admin's without knowing which
 * is which.
 */
export function PaymentProofDialog({
  open,
  onOpenChange,
  title,
  description,
  load,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  load: () => Promise<string>;
}) {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }

    let revoked = false;
    let url: string | null = null;

    load()
      .then((result) => {
        if (revoked) {
          // Closed while the fetch was in flight — release it rather
          // than leaking a blob for the life of the tab.
          URL.revokeObjectURL(result);
          return;
        }
        url = result;
        setObjectUrl(result);
      })
      .catch((err: unknown) => {
        setError(
          err instanceof ApiError ? err.message : "Could not load the receipt.",
        );
      });

    // Both resets live in the cleanup rather than at the top of the
    // effect: a synchronous setState in an effect body triggers a
    // cascading render (and the lint rule that says so), while cleanup
    // runs before the next open — so a previous failure is cleared by
    // the time the dialog is reopened, which is when it matters.
    return () => {
      revoked = true;
      setObjectUrl(null);
      setError(null);
      if (url) {
        URL.revokeObjectURL(url);
      }
    };
  }, [open, load]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description ? (
            <DialogDescription>{description}</DialogDescription>
          ) : null}
        </DialogHeader>
        <div className="flex min-h-56 items-center justify-center overflow-hidden rounded-lg border bg-muted/40">
          {error ? (
            <p className="flex items-center gap-2 p-6 text-sm text-destructive">
              <FileWarning className="size-4 shrink-0" />
              {error}
            </p>
          ) : objectUrl ? (
            // Unoptimized: this is a blob: URL that exists only in this
            // tab, so there is nothing for the image optimizer to fetch
            // or cache — and caching a payment receipt is precisely what
            // must not happen.
            <Image
              src={objectUrl}
              alt="Payment receipt"
              width={800}
              height={800}
              unoptimized
              className="max-h-[60vh] w-auto object-contain"
            />
          ) : (
            <Loader2 className="size-5 animate-spin text-muted-foreground" />
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
