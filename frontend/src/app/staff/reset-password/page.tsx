"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AuthPageShell } from "@/components/staff/auth-page-shell";
import { authApi } from "@/lib/api/auth";
import { ApiError } from "@/lib/api/client";
import { useAuth } from "@/lib/auth/auth-context";

const MIN_PASSWORD_LENGTH = 8;

function ResetPasswordForm() {
  const token = useSearchParams().get("token");
  const { adoptSession } = useAuth();
  const router = useRouter();

  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();

    if (!token) {
      return;
    }

    // Checked here rather than left to the API: the two fields exist for
    // this comparison alone, and the backend never sees the second one.
    if (password !== confirmation) {
      setError("The two passwords don't match.");
      return;
    }

    setError(null);
    setIsSubmitting(true);

    try {
      // Redeeming the link signs the account straight in — no second trip
      // through the login form with a password set ten seconds ago.
      adoptSession(await authApi.resetPassword(token, password));
      toast.success("Password updated");
      router.replace("/staff");
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Something went wrong. Please try again.",
      );
      setIsSubmitting(false);
    }
  }

  // Mail clients that wrap long URLs are the usual cause, so the message
  // says so rather than implying the link was tampered with.
  if (!token) {
    return (
      <AuthPageShell title="This link is incomplete">
        <p className="text-sm text-muted-foreground">
          The address is missing its reset token. Try opening the link from
          your email again — some mail apps break long links across lines —
          or request a fresh one.
        </p>
        <Button
          nativeButton={false}
          render={<Link href="/staff/forgot-password" />}
          size="lg"
          className="mt-4 w-full"
        >
          Request a new link
        </Button>
      </AuthPageShell>
    );
  }

  return (
    <AuthPageShell
      title="Set a new password"
      description="Choose a new password for your staff account. Anyone still signed in with the old one will be signed out."
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="password">New password</Label>
          <Input
            id="password"
            type="password"
            autoComplete="new-password"
            required
            autoFocus
            minLength={MIN_PASSWORD_LENGTH}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
          <p className="text-xs text-muted-foreground">
            At least {MIN_PASSWORD_LENGTH} characters.
          </p>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="confirm-password">Confirm new password</Label>
          <Input
            id="confirm-password"
            type="password"
            autoComplete="new-password"
            required
            minLength={MIN_PASSWORD_LENGTH}
            value={confirmation}
            onChange={(event) => setConfirmation(event.target.value)}
          />
        </div>
        {error ? (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
        <Button
          type="submit"
          size="lg"
          disabled={isSubmitting}
          className="mt-1"
        >
          {isSubmitting ? (
            <Loader2 className="animate-spin" />
          ) : (
            "Save and sign in"
          )}
        </Button>
      </form>
      <div className="mt-6 border-t pt-5 text-center">
        <Link
          href="/staff/forgot-password"
          className="text-sm font-medium text-primary underline-offset-4 hover:underline"
        >
          Request a new link
        </Link>
      </div>
    </AuthPageShell>
  );
}

/**
 * useSearchParams needs a Suspense boundary above it, or the whole route
 * opts out of static rendering at build time.
 */
export default function StaffResetPasswordPage() {
  return (
    <Suspense
      fallback={
        <div className="flex flex-1 items-center justify-center py-24">
          <Loader2 className="size-6 animate-spin text-muted-foreground" />
        </div>
      }
    >
      <ResetPasswordForm />
    </Suspense>
  );
}
