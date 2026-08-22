"use client";

import { useState } from "react";
import { Loader2, MailCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { authApi } from "@/lib/api/auth";
import { ApiError } from "@/lib/api/client";

/**
 * "Send the confirmation link again", for an address the user has just
 * typed somewhere — the sign-up screen and the sign-in screen both need
 * it, and neither has a session to do it with.
 *
 * The success message is deliberately vague: the endpoint answers 202
 * whether the address has an account, has no account, or is already
 * verified (see AuthService.resendVerification), because saying which
 * would let anyone test addresses against the user table. Reporting
 * "sent!" here would put back exactly the leak the backend removed, so
 * this says only that a link is on its way *if one is needed*.
 */
export function ResendVerification({
  email,
  label = "Send it again",
}: {
  email: string;
  label?: string;
}) {
  const [isSending, setIsSending] = useState(false);
  const [hasSent, setHasSent] = useState(false);

  async function handleResend() {
    setIsSending(true);
    try {
      await authApi.resendVerification(email);
      setHasSent(true);
      toast.success("If that address needs confirming, a new link is on its way.");
    } catch (err) {
      // The one failure worth surfacing is the rate limit — it's the
      // only one the user can act on, by waiting.
      toast.error(
        err instanceof ApiError && err.statusCode === 429
          ? "Too many requests. Wait a little while before asking for another link."
          : "Couldn't send the email. Please try again.",
      );
    } finally {
      setIsSending(false);
    }
  }

  return (
    <Button
      variant="outline"
      size="lg"
      className="w-full"
      onClick={handleResend}
      disabled={isSending}
    >
      {isSending ? <Loader2 className="animate-spin" /> : null}
      {hasSent && !isSending ? <MailCheck className="size-4" /> : null}
      {label}
    </Button>
  );
}
