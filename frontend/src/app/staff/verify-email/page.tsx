"use client";

import { Suspense, useCallback } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { CircleAlert, CircleCheckBig, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AuthPageShell } from "@/components/staff/auth-page-shell";
import { authApi } from "@/lib/api/auth";
import { useAsync } from "@/lib/hooks/use-async";

/**
 * Redeems the link from the sign-up email — the step that turns a
 * newly registered account into one that can actually be used.
 *
 * Runs the moment the page opens rather than behind a "confirm" button:
 * the click in the email *was* the confirmation, and a second one only
 * adds a step that some people won't take. Safe to do on load even
 * though verifying now unlocks the account, because it unlocks it for
 * whoever holds the password, not for whoever opened this page — no
 * session is created here. A mail client prefetching the URL just means
 * the account is ready by the time the human arrives.
 */
function VerifyEmailResult() {
  const token = useSearchParams().get("token");

  const verify = useCallback(
    () => (token ? authApi.verifyEmail(token) : Promise.resolve(null)),
    [token],
  );
  const { data: user, error, isLoading } = useAsync(verify);

  if (!token) {
    return (
      <AuthPageShell title="This link is incomplete">
        <p className="text-sm text-muted-foreground">
          The address is missing its verification token. Try opening the link
          from your email again — some mail apps break long links across lines
          — or ask for a fresh one from the sign-in page.
        </p>
        <SignInButton />
      </AuthPageShell>
    );
  }

  if (isLoading) {
    return (
      <AuthPageShell title="Confirming your email">
        <div className="flex items-center gap-2.5 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" />
          One moment…
        </div>
      </AuthPageShell>
    );
  }

  if (error) {
    return (
      <AuthPageShell title="We couldn't confirm this link">
        <div className="flex flex-col gap-3">
          <CircleAlert className="size-8 text-destructive" />
          <p className="text-sm text-muted-foreground">{error}</p>
          <p className="text-xs text-muted-foreground">
            Verification links last 24 hours and work once. Try signing in —
            if the address still needs confirming, you&apos;ll be offered a
            fresh link there.
          </p>
          <SignInButton />
        </div>
      </AuthPageShell>
    );
  }

  return (
    <AuthPageShell title="Email confirmed">
      <div className="flex flex-col gap-3">
        <CircleCheckBig className="size-8 text-primary" />
        <p className="text-sm text-muted-foreground">
          {user ? (
            <>
              <span className="font-medium text-foreground">{user.email}</span>{" "}
              is confirmed. Your account is ready — sign in to get started.
            </>
          ) : (
            "Your address is confirmed. Sign in to get started."
          )}
        </p>
        <SignInButton label="Sign in" />
      </div>
    </AuthPageShell>
  );
}

/**
 * Always points at the login page rather than straight into the
 * dashboard: this browser is whichever one opened the email, which
 * frequently isn't the one holding a session. RequireAuth would bounce
 * it to /staff/login anyway — better to say so than to flash a redirect.
 */
function SignInButton({ label = "Go to sign in" }: { label?: string }) {
  return (
    <Button
      nativeButton={false}
      render={<Link href="/staff/login" />}
      size="lg"
      className="mt-1 w-full"
    >
      {label}
    </Button>
  );
}

export default function StaffVerifyEmailPage() {
  return (
    <Suspense
      fallback={
        <div className="flex flex-1 items-center justify-center py-24">
          <Loader2 className="size-6 animate-spin text-muted-foreground" />
        </div>
      }
    >
      <VerifyEmailResult />
    </Suspense>
  );
}
