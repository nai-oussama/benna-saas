"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback } from "react";
import { CircleAlert, Clock, UserRoundCog } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { subscriptionsApi } from "@/lib/api/subscriptions";
import type { Subscription } from "@/lib/api/types";
import { useAuth } from "@/lib/auth/auth-context";
import { formatRole } from "@/lib/format";
import { useAsync } from "@/lib/hooks/use-async";

/**
 * What the dashboard has to say out loud about the current session,
 * pinned above every page.
 *
 * There used to be a second banner here, nagging accounts whose address
 * wasn't confirmed. It went when verification became mandatory: an
 * unverified account can no longer sign in, so nobody who could see the
 * banner still needs it (see EmailVerifiedGuard). The nagging now
 * happens where it can actually be acted on — the sign-in and sign-up
 * screens, via ResendVerification.
 */
export function SessionBanners() {
  return (
    <>
      <ImpersonationBanner />
      <SubscriptionBanner />
    </>
  );
}

/** Below this, the trial is close enough to the end that an Owner needs
 * to be told without going looking. Above it, the countdown lives on the
 * subscription page and nowhere else — a banner that is always on screen
 * stops being read. */
const TRIAL_WARNING_DAYS = 5;

/**
 * Tells an Owner their trial is nearly over, or that their subscription
 * has lapsed and the restaurant has stopped serving.
 *
 * Owner-only, because it is the only role that can do anything about it
 * — and because it is the only role the billing endpoints answer at all.
 * Silent while a subscription is comfortably active, so that when it does
 * appear it means something.
 */
function SubscriptionBanner() {
  const { user, token } = useAuth();
  const pathname = usePathname();

  const isOwner = user?.role === "OWNER" && Boolean(token);
  const fetchSubscription = useCallback(
    () =>
      isOwner
        ? subscriptionsApi.mine(token as string)
        : Promise.resolve(null as Subscription | null),
    [isOwner, token],
  );
  const { data } = useAsync<Subscription | null>(fetchSubscription);

  if (!data) {
    return null;
  }

  // Already on the page the banner would send them to.
  if (pathname.startsWith("/staff/subscription")) {
    return null;
  }

  const lapsed = !data.entitled;
  const endingSoon =
    data.entitled &&
    data.status === "TRIAL" &&
    data.daysRemaining <= TRIAL_WARNING_DAYS;

  if (!lapsed && !endingSoon) {
    return null;
  }

  return (
    <div
      className={
        lapsed
          ? "flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-destructive/30 bg-destructive/10 px-4 py-2.5 md:px-6"
          : "flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-brand-yellow/40 bg-brand-yellow/15 px-4 py-2.5 md:px-6"
      }
    >
      <p className="flex items-center gap-2 text-sm">
        {lapsed ? (
          <CircleAlert className="size-4 shrink-0 text-destructive" aria-hidden />
        ) : (
          <Clock className="size-4 shrink-0" aria-hidden />
        )}
        <span>
          {lapsed ? (
            <>
              <span className="font-medium">
                {data.status === "SUSPENDED"
                  ? "Your subscription is suspended."
                  : "Your subscription has expired."}
              </span>{" "}
              Your menu and orders are safe — customers can&apos;t be served
              until it&apos;s active again.
            </>
          ) : (
            <>
              <span className="font-medium">
                {data.daysRemaining}{" "}
                {data.daysRemaining === 1 ? "day" : "days"} left
              </span>{" "}
              on your free trial.
            </>
          )}
        </span>
      </p>
      <Button
        size="sm"
        nativeButton={false}
        variant={lapsed ? "default" : "outline"}
        render={<Link href="/staff/subscription" />}
      >
        {lapsed ? "Subscribe now" : "View plan"}
      </Button>
    </div>
  );
}

/**
 * Shown while an Owner is signed in as one of their staff. Deliberately
 * loud and always on screen — the whole risk of "sign in as" is losing
 * track of whose account you're changing things in.
 */
function ImpersonationBanner() {
  const { user, impersonator, stopImpersonating } = useAuth();
  const router = useRouter();

  if (!impersonator || !user) {
    return null;
  }

  function handleReturn() {
    stopImpersonating();
    toast.success("Back in your own account");
    // Home rather than back to the current page: half the dashboard is
    // role-gated, and the page that made sense as a Server usually isn't
    // the one an Owner wants to land on.
    router.replace("/staff");
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-amber-500/30 bg-amber-500/15 px-4 py-2.5 md:px-6">
      <p className="flex items-center gap-2 text-sm">
        <UserRoundCog className="size-4 shrink-0" aria-hidden />
        <span>
          You&apos;re signed in as{" "}
          <span className="font-medium">{user.name}</span> (
          {formatRole(user.role)}). Anything you do here is recorded as them.
        </span>
      </p>
      <Button size="sm" variant="outline" onClick={handleReturn}>
        Return to my account
      </Button>
    </div>
  );
}

