"use client";

import { Toaster } from "@/components/ui/sonner";
import { useI18n } from "@/lib/i18n/i18n-provider";

/**
 * Sonner reads the page direction once, when it mounts
 * (`dir = getDocumentDirection()`), so a toast raised after someone
 * switches to Arabic would still slide in from the left-to-right side
 * and align its text the wrong way. Passing `dir` explicitly keeps the
 * toasts in step with the rest of the page.
 */
export function LocalizedToaster() {
  const { dir } = useI18n();

  return <Toaster dir={dir} />;
}
