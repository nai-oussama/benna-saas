"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { CircleAlert, CircleCheckBig, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AuthPageShell } from "@/components/staff/auth-page-shell";
import { getSupabaseClient } from "@/lib/supabase/client";

/**
 * Where Supabase sends a browser after it confirms an address.
 *
 * The mechanics changed completely with the move to Supabase Auth, and
 * this page got simpler for it. It used to redeem a token of ours by
 * POSTing it to the API. Now the link in the email goes to *Supabase*,
 * which verifies it, marks the address confirmed, and redirects here
 * with a session in the URL fragment. Nothing is redeemed on this page
 * at all — by the time it renders, the work is done.
 *
 * What it does instead is report the outcome, which is not quite
 * nothing: Supabase signals failure by putting `error` and
 * `error_description` in that same fragment (an expired link, a reused
 * one), and a page that ignored them would cheerfully claim success for
 * a link that had done nothing.
 *
 * The Supabase client picks the session out of the fragment on load
 * (`detectSessionInUrl`) and strips it from the address bar, so the
 * token never lingers in history or in a referrer.
 */
type VerificationState =
  | { status: "pending" }
  | { status: "confirmed"; email: string | null }
  | { status: "failed"; reason: string };

/**
 * Supabase puts both success and failure in the URL *fragment*, not the
 * query string — `#access_token=…` or `#error=…&error_description=…`.
 * `useSearchParams` cannot see a fragment, so it is parsed by hand.
 *
 * Read once, synchronously, before the Supabase client has a chance to
 * clear it.
 */
function readFragment(): URLSearchParams {
  if (typeof window === "undefined") {
    return new URLSearchParams();
  }

  return new URLSearchParams(window.location.hash.replace(/^#/, ""));
}

function VerifyEmailResult() {
  // Kept only to distinguish "arrived here from an email link" from
  // "typed the URL in": Supabase adds `type=signup` to the redirect.
  const searchParams = useSearchParams();
  const [state, setState] = useState<VerificationState>({ status: "pending" });

  useEffect(() => {
    let active = true;

    async function resolve() {
      // Read before awaiting anything, so the Supabase client has the
      // smallest possible chance to have already consumed and stripped
      // the fragment.
      const fragment = readFragment();
      const linkError =
        fragment.get("error_description") ?? fragment.get("error");
      const hadToken =
        fragment.has("access_token") || searchParams.has("type");

      // Asked of the client rather than raced against it: a session
      // present here means Supabase accepted the link.
      const {
        data: { session },
      } = await getSupabaseClient().auth.getSession();

      if (!active) {
        return;
      }

      if (session) {
        setState({ status: "confirmed", email: session.user.email ?? null });
        return;
      }

      if (linkError) {
        // URLSearchParams has already decoded this, `+` included.
        setState({ status: "failed", reason: linkError });
        return;
      }

      setState(
        hadToken
          ? {
              status: "failed",
              reason:
                "This confirmation link could not be used. It may have expired or already been used.",
            }
          : {
              status: "failed",
              reason:
                "This page is where a confirmation link lands. Open the link from your email to confirm your address.",
            },
      );
    }

    void resolve();

    return () => {
      active = false;
    };
  }, [searchParams]);

  if (state.status === "pending") {
    return (
      <AuthPageShell title="Confirming your email">
        <div className="flex items-center gap-2.5 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" />
          One moment…
        </div>
      </AuthPageShell>
    );
  }

  if (state.status === "failed") {
    return (
      <AuthPageShell title="We couldn't confirm this link">
        <div className="flex flex-col gap-3">
          <CircleAlert className="size-8 text-destructive" />
          <p className="text-sm text-muted-foreground">{state.reason}</p>
          <p className="text-xs text-muted-foreground">
            Confirmation links expire and work once. Try signing in — if the
            address still needs confirming, you&apos;ll be offered a fresh
            link there.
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
          {state.email ? (
            <>
              <span className="font-medium text-foreground">{state.email}</span>{" "}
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
 * dashboard.
 *
 * There is a real session in the browser at this point, so going
 * straight through would technically work — but signing in is what
 * brings the confirmation across to our own records (see
 * AuthService.login, which syncs `emailVerifiedAt` from Supabase on
 * sign-in). Skipping it would land the user on a dashboard that then
 * refused every request as unverified.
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
