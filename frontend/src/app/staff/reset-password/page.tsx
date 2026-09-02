"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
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
import { getSupabaseClient } from "@/lib/supabase/client";

const MIN_PASSWORD_LENGTH = 8;

/**
 * Where Supabase sends a browser holding a recovery link.
 *
 * No token is read from the URL any more. Supabase's link goes to
 * Supabase, which verifies it and redirects here having already
 * established a session — a narrow one, but a real one. That session is
 * the proof of mailbox control, and it travels to the API in the
 * Authorization header like any other, so the only thing this form
 * still has to collect is the new password.
 *
 * The session is what gates the form: without one, there is nothing to
 * authorize the change and the user is sent back to request a fresh
 * link.
 */
type RecoveryState =
  | { status: "checking" }
  | { status: "ready"; accessToken: string }
  | { status: "unauthorized"; reason: string };

/**
 * Supabase reports a dead recovery link in the URL fragment rather than
 * the query string, so `useSearchParams` cannot see it.
 */
function readFragmentError(): string | null {
  if (typeof window === "undefined") {
    return null;
  }

  const fragment = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  const error = fragment.get("error_description") ?? fragment.get("error");

  return error ? error.replace(/\+/g, " ") : null;
}

function ResetPasswordForm() {
  const { adoptSession } = useAuth();
  const router = useRouter();

  const [recovery, setRecovery] = useState<RecoveryState>({
    status: "checking",
  });
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    let active = true;

    async function resolve() {
      // Read before awaiting, so the Supabase client has the smallest
      // possible chance to have already consumed and stripped the
      // fragment.
      const linkError = readFragmentError();

      // Asked of the client rather than read from the URL, because the
      // client consumes the fragment on load and establishes the session
      // from it.
      const {
        data: { session },
      } = await getSupabaseClient().auth.getSession();

      if (!active) {
        return;
      }

      if (session) {
        setRecovery({ status: "ready", accessToken: session.access_token });
        return;
      }

      setRecovery({
        status: "unauthorized",
        reason:
          linkError ?? "This reset link has expired or has already been used.",
      });
    }

    void resolve();

    return () => {
      active = false;
    };
  }, []);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();

    if (recovery.status !== "ready") {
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
      // The API sets the password, revokes every existing session, then
      // signs the account back in — so what comes back is a session
      // minted *after* the revocation, and this browser is the only one
      // left holding a working one.
      await adoptSession(
        await authApi.resetPassword(password, recovery.accessToken),
      );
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

  if (recovery.status === "checking") {
    return (
      <AuthPageShell title="Set a new password">
        <div className="flex items-center gap-2.5 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" />
          Checking your link…
        </div>
      </AuthPageShell>
    );
  }

  if (recovery.status === "unauthorized") {
    return (
      <AuthPageShell title="This link can't be used">
        <p className="text-sm text-muted-foreground">
          {recovery.reason} Reset links work once and expire after an hour —
          request a fresh one and open it from your email.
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
