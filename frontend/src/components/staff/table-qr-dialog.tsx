"use client";

import { useRef, useState } from "react";
import QRCode from "react-qr-code";
import { Download, Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { ApiError } from "@/lib/api/client";
import { tablesApi } from "@/lib/api/tables";
import { useAuth } from "@/lib/auth/auth-context";
import type { Table } from "@/lib/api/types";

function scanUrlFor(qrToken: string): string {
  // Set in .env.local for LAN testing (e.g. scanning from a phone) — a
  // QR code baked with "localhost" resolves to the scanning device, not
  // this machine. Falls back to the browser origin so plain Mac-only
  // testing keeps working with no config.
  const configuredBaseUrl = process.env.NEXT_PUBLIC_APP_BASE_URL;
  if (configuredBaseUrl) {
    return `${configuredBaseUrl.replace(/\/+$/, "")}/t/${qrToken}`;
  }
  if (typeof window === "undefined") return "";
  return `${window.location.origin}/t/${qrToken}`;
}

export function TableQrDialog({
  table,
  restaurantId,
  open,
  onOpenChange,
  onRegenerated,
}: {
  table: Table;
  restaurantId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRegenerated: (table: Table) => void;
}) {
  const { token } = useAuth();
  const svgWrapperRef = useRef<HTMLDivElement>(null);
  const [isRegenerating, setIsRegenerating] = useState(false);

  const scanUrl = scanUrlFor(table.qrToken);

  function handleDownload() {
    const svg = svgWrapperRef.current?.querySelector("svg");
    if (!svg) return;

    const serialized = new XMLSerializer().serializeToString(svg);
    const blob = new Blob([serialized], { type: "image/svg+xml" });
    const url = URL.createObjectURL(blob);

    const link = document.createElement("a");
    link.href = url;
    link.download = `table-${table.tableNumber}-qr.svg`;
    link.click();

    URL.revokeObjectURL(url);
  }

  async function handleRegenerate() {
    if (!token) return;
    setIsRegenerating(true);
    try {
      const updated = await tablesApi.regenerateQr(restaurantId, table.id, token);
      onRegenerated(updated);
      toast.success("QR code regenerated — the old code no longer works.");
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : "Failed to regenerate QR code.",
      );
    } finally {
      setIsRegenerating(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xs">
        <DialogHeader>
          <DialogTitle>Table {table.tableNumber}</DialogTitle>
          <DialogDescription>
            Print this code and place it on the table. Scanning it opens the
            menu for this table directly.
          </DialogDescription>
        </DialogHeader>

        <div
          ref={svgWrapperRef}
          className="flex justify-center rounded-lg bg-white p-4"
        >
          <QRCode value={scanUrl} size={200} />
        </div>

        <p className="break-all text-center text-xs text-muted-foreground">
          {scanUrl}
        </p>

        <div className="flex flex-col gap-2 sm:flex-row">
          <Button
            variant="outline"
            className="flex-1"
            onClick={handleDownload}
          >
            <Download />
            Download SVG
          </Button>

          <AlertDialog>
            <AlertDialogTrigger render={<Button variant="outline" className="flex-1" />}>
              <RefreshCw />
              Regenerate
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Regenerate this QR code?</AlertDialogTitle>
                <AlertDialogDescription>
                  The current code will stop working immediately. Anyone with
                  the old printed code will see a &quot;no longer valid&quot;
                  message and need the new one.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  disabled={isRegenerating}
                  onClick={(event) => {
                    event.preventDefault();
                    void handleRegenerate();
                  }}
                >
                  {isRegenerating ? <Loader2 className="animate-spin" /> : null}
                  Regenerate
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </DialogContent>
    </Dialog>
  );
}
