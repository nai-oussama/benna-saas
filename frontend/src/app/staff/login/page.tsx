"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2, UtensilsCrossed } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { BrowseRestaurantsLink } from "@/components/staff/browse-restaurants-link";
import { ResendVerification } from "@/components/staff/resend-verification";
import { ApiError } from "@/lib/api/client";
import { useAuth } from "@/lib/auth/auth-context";

/** Matches EMAIL_NOT_VERIFIED_CODE on the backend, surfaced by the API
 * client as ApiError.errorCode. */
const EMAIL_NOT_VERIFIED = "EmailNotVerified";

export default function StaffLoginPage() {
  const { user, isLoading: isAuthLoading, login } = useAuth();
  const router = useRouter();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  /** Set when the credentials were right but the address isn't confirmed
   * — the one sign-in failure with an action attached to it. */
  const [needsVerification, setNeedsVerification] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!isAuthLoading && user) {
      router.replace("/staff");
    }
  }, [isAuthLoading, user, router]);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setNeedsVerification(false);
    setIsSubmitting(true);

    try {
      await login(email, password);
      router.replace("/staff");
    } catch (err) {
      // Branching on the code rather than the message: the backend
      // tags this one 403 as EmailNotVerified precisely so the UI can
      // offer the resend instead of leaving the user staring at a wall
      // (see EmailNotVerifiedException).
      if (err instanceof ApiError && err.errorCode === EMAIL_NOT_VERIFIED) {
        setNeedsVerification(true);
      }

      setError(
        err instanceof ApiError
          ? err.message
          : "Something went wrong. Please try again.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="flex flex-1 items-center justify-center bg-muted/30 px-4 py-16">
      <div className="flex w-full max-w-sm flex-col items-center">
        <div className="mb-5 flex size-12 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-lg shadow-primary/20">
          <UtensilsCrossed className="size-6" />
        </div>
        <Card className="w-full">
          <CardHeader>
            <CardTitle className="text-lg">Staff sign in</CardTitle>
            <CardDescription>
              Sign in with your restaurant staff account to manage orders, the
              menu, and tables.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="email">Email</Label>
                <Input
                  id="email"
                  type="email"
                  autoComplete="username"
                  required
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="owner@demo-restaurant.test"
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <div className="flex items-baseline justify-between gap-2">
                  <Label htmlFor="password">Password</Label>
                  <Link
                    href="/staff/forgot-password"
                    className="text-xs font-medium text-primary underline-offset-4 hover:underline"
                  >
                    Forgot password?
                  </Link>
                </div>
                <Input
                  id="password"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                />
              </div>
              {error ? (
                <Alert variant={needsVerification ? "default" : "destructive"}>
                  <AlertDescription>{error}</AlertDescription>
                </Alert>
              ) : null}
              {needsVerification ? (
                <ResendVerification
                  email={email}
                  label="Send me a new confirmation link"
                />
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
                  "Sign in"
                )}
              </Button>
            </form>
            <div className="mt-6 border-t pt-5 text-center">
              <p className="text-sm text-muted-foreground">
                Don&apos;t have a restaurant account yet?
              </p>
              <Button
                nativeButton={false}
                render={<Link href="/staff/register" />}
                variant="outline"
                size="lg"
                className="mt-3 w-full"
              >
                Create a restaurant account
              </Button>
            </div>
          </CardContent>
        </Card>
        <BrowseRestaurantsLink />
      </div>
    </div>
  );
}
