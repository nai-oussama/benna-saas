"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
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
import { Button, type buttonVariants } from "@/components/ui/button";
import { useOptionalT } from "@/lib/i18n/i18n-provider";
import type { VariantProps } from "class-variance-authority";

/** Shared destructive/blocking-action confirmation, used by every staff
 * delete/regenerate action so the interaction pattern stays consistent. */
export function ConfirmActionDialog({
  triggerContent,
  triggerVariant = "ghost",
  triggerSize = "icon-sm",
  title,
  description,
  confirmLabel,
  destructive = true,
  onConfirm,
}: {
  triggerContent: React.ReactNode;
  triggerVariant?: VariantProps<typeof buttonVariants>["variant"];
  triggerSize?: VariantProps<typeof buttonVariants>["size"];
  title: string;
  description: string;
  /** Defaults to a translated "Confirm". */
  confirmLabel?: string;
  destructive?: boolean;
  onConfirm: () => Promise<void> | void;
}) {
  // Optional: this dialog started as staff-only chrome and is now also
  // the customer app's "call a server" confirmation, which does have a
  // locale. Staff keeps the English fallback.
  const t = useOptionalT();
  const [isOpen, setIsOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  async function handleConfirm() {
    setIsLoading(true);
    try {
      await onConfirm();
      setIsOpen(false);
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <AlertDialog open={isOpen} onOpenChange={setIsOpen}>
      <AlertDialogTrigger render={<Button variant={triggerVariant} size={triggerSize} />}>
        {triggerContent}
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t.common.cancel}</AlertDialogCancel>
          <AlertDialogAction
            variant={destructive ? "destructive" : "default"}
            disabled={isLoading}
            onClick={(event) => {
              event.preventDefault();
              void handleConfirm();
            }}
          >
            {isLoading ? <Loader2 className="animate-spin" /> : null}
            {confirmLabel ?? t.common.confirm}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
