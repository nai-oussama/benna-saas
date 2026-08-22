"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2, MailCheck, UtensilsCrossed } from "lucide-react";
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
import { AuthPageShell } from "@/components/staff/auth-page-shell";
import { ResendVerification } from "@/components/staff/resend-verification";
import { ApiError } from "@/lib/api/client";
import { useAuth } from "@/lib/auth/auth-context";

const MIN_PASSWORD_LENGTH = 8;

const EMPTY_FORM = {
  restaurantName: "",
  restaurantPhone: "",
  restaurantAddress: "",
  currency: "DZD",
  name: "",
  email: "",
  password: "",
};

/**
 * Self-service restaurant sign-up. Creates the tenant and its Owner in
 * one request (POST /auth/register) — and then stops, because
 * verification is mandatory: the account exists but can do nothing until
 * the emailed link is clicked, so there is no session to land anywhere
 * with. The Owner adds Managers and Kitchen Staff from /staff/team once
 * they're in, which is the only way further accounts are created.
 */
export default function StaffRegisterPage() {
  const { user, isLoading: isAuthLoading, register } = useAuth();
  const router = useRouter();

  const [form, setForm] = useState(EMPTY_FORM);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  /** The address we told to go check its inbox, or null while the form
   * is still showing. */
  const [submittedEmail, setSubmittedEmail] = useState<string | null>(null);

  useEffect(() => {
    if (!isAuthLoading && user) {
      router.replace("/staff");
    }
  }, [isAuthLoading, user, router]);

  function update(field: keyof typeof EMPTY_FORM, value: string) {
    setForm((prev) => ({ ...prev, [field]: value }));
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setIsSubmitting(true);

    try {
      const result = await register({
        restaurantName: form.restaurantName,
        restaurantPhone: form.restaurantPhone,
        // Omitted rather than sent empty: the API treats a blank address
        // as no address, and an empty string would fail its length rule.
        restaurantAddress: form.restaurantAddress.trim() || undefined,
        currency: form.currency,
        name: form.name,
        email: form.email,
        password: form.password,
      });
      setSubmittedEmail(result.email);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Something went wrong. Please try again.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  if (submittedEmail) {
    return <CheckYourInbox email={submittedEmail} />;
  }

  return (
    <div className="flex flex-1 items-center justify-center bg-muted/30 px-4 py-16">
      <div className="flex w-full max-w-md flex-col items-center">
        <div className="mb-5 flex size-12 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-lg shadow-primary/20">
          <UtensilsCrossed className="size-6" />
        </div>
        <Card className="w-full">
          <CardHeader>
            <CardTitle className="text-lg">Create a restaurant account</CardTitle>
            <CardDescription>
              Set up your restaurant and its owner account. We&apos;ll email you
              a link to confirm your address — you&apos;ll need it to sign in.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="flex flex-col gap-4">
              <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="restaurant-name">Restaurant name</Label>
                  <Input
                    id="restaurant-name"
                    required
                    maxLength={200}
                    value={form.restaurantName}
                    onChange={(event) =>
                      update("restaurantName", event.target.value)
                    }
                    placeholder="Bella Napoli"
                  />
                </div>
                <div className="flex flex-col gap-1.5 sm:w-28">
                  <Label htmlFor="currency">Currency</Label>
                  <Input
                    id="currency"
                    required
                    maxLength={3}
                    value={form.currency}
                    onChange={(event) =>
                      update("currency", event.target.value.toUpperCase())
                    }
                    placeholder="DZD"
                  />
                </div>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="restaurant-phone">Restaurant phone</Label>
                <Input
                  id="restaurant-phone"
                  type="tel"
                  required
                  minLength={8}
                  maxLength={30}
                  autoComplete="tel"
                  value={form.restaurantPhone}
                  onChange={(event) =>
                    update("restaurantPhone", event.target.value)
                  }
                  placeholder="0555 01 02 03"
                />
                <p className="text-xs text-muted-foreground">
                  Used to confirm this is a new business — each business gets
                  one free 15-day trial.
                </p>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="restaurant-address">
                  Address{" "}
                  <span className="font-normal text-muted-foreground">
                    (optional)
                  </span>
                </Label>
                <Input
                  id="restaurant-address"
                  maxLength={300}
                  autoComplete="street-address"
                  value={form.restaurantAddress}
                  onChange={(event) =>
                    update("restaurantAddress", event.target.value)
                  }
                  placeholder="12 Rue Didouche Mourad, Alger"
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="owner-name">Your name</Label>
                <Input
                  id="owner-name"
                  required
                  maxLength={120}
                  autoComplete="name"
                  value={form.name}
                  onChange={(event) => update("name", event.target.value)}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="email">Email</Label>
                <Input
                  id="email"
                  type="email"
                  required
                  autoComplete="username"
                  value={form.email}
                  onChange={(event) => update("email", event.target.value)}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="password">Password</Label>
                <Input
                  id="password"
                  type="password"
                  required
                  minLength={MIN_PASSWORD_LENGTH}
                  autoComplete="new-password"
                  value={form.password}
                  onChange={(event) => update("password", event.target.value)}
                />
                <p className="text-xs text-muted-foreground">
                  At least {MIN_PASSWORD_LENGTH} characters.
                </p>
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
                  "Create account"
                )}
              </Button>
            </form>
            <p className="mt-6 border-t pt-5 text-center text-sm text-muted-foreground">
              Already have an account?{" "}
              <Link
                href="/staff/login"
                className="font-medium text-primary underline-offset-4 hover:underline"
              >
                Sign in
              </Link>
            </p>
          </CardContent>
        </Card>
        <BrowseRestaurantsLink />
      </div>
    </div>
  );
}

/**
 * Where sign-up ends, instead of the dashboard.
 *
 * Says nothing about whether an account was actually created: the same
 * response comes back for an address that already had one, and the
 * backend goes to some trouble not to distinguish them (see
 * AuthService.register). Wording that promised "your account is ready"
 * would leak, through the UI, precisely what the API refuses to say —
 * so this talks about the *email* throughout, which is true either way.
 */
function CheckYourInbox({ email }: { email: string }) {
  return (
    <AuthPageShell title="Confirm your email">
      <div className="flex flex-col gap-4">
        <MailCheck className="size-8 text-primary" />
        <p className="text-sm text-muted-foreground">
          We&apos;ve sent a confirmation link to{" "}
          <span className="font-medium text-foreground">{email}</span>. Click it
          to finish setting up your restaurant and sign in.
        </p>
        <p className="text-xs text-muted-foreground">
          The link works once and expires in 24 hours. Nothing is accessible
          until the address is confirmed — check your spam folder if it
          hasn&apos;t arrived in a minute or two.
        </p>
        <ResendVerification email={email} />
        <Button
          nativeButton={false}
          render={<Link href="/staff/login" />}
          variant="ghost"
          size="lg"
          className="w-full"
        >
          Back to sign in
        </Button>
      </div>
    </AuthPageShell>
  );
}
