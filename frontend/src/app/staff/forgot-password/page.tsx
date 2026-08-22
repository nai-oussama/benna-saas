"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, Loader2, MailCheck } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AuthPageShell } from "@/components/staff/auth-page-shell";
import { authApi } from "@/lib/api/auth";
import { ApiError } from "@/lib/api/client";

/**
 * "I forgot my password". Sends a reset link to the address given.
 *
 * The confirmation deliberately doesn't say whether an account exists —
 * the API answers identically either way (see AuthService.forgotPassword),
 * and a screen that said "no account with that email" would hand back
 * exactly the fact the API refuses to disclose.
 */
export default function StaffForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSent, setIsSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setIsSubmitting(true);

    try {
      await authApi.forgotPassword(email);
      setIsSent(true);
    } catch (err) {
      // Only ever a rate limit or an outage — the endpoint doesn't fail
      // on an unknown address.
      setError(
        err instanceof ApiError
          ? err.message
          : "Something went wrong. Please try again.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  if (isSent) {
    return (
      <AuthPageShell title="Check your email">
        <div className="flex flex-col items-center gap-3 text-center">
          <MailCheck className="size-8 text-primary" />
          <p className="text-sm text-muted-foreground">
            If <span className="font-medium text-foreground">{email}</span> has
            a staff account, a link to set a new password is on its way. It
            works once, and expires in an hour.
          </p>
          <p className="text-xs text-muted-foreground">
            Nothing arrived? Check the spam folder, or ask whoever owns the
            restaurant to reset it for you from the Staff Accounts page.
          </p>
          <Button
            nativeButton={false}
            render={<Link href="/staff/login" />}
            variant="outline"
            size="lg"
            className="mt-2 w-full"
          >
            Back to sign in
          </Button>
        </div>
      </AuthPageShell>
    );
  }

  return (
    <AuthPageShell
      title="Reset your password"
      description="Enter the email address on your staff account and we'll send you a link to set a new password."
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="email">Email</Label>
          <Input
            id="email"
            type="email"
            autoComplete="username"
            required
            autoFocus
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="owner@demo-restaurant.test"
          />
        </div>
        {error ? (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
        <Button type="submit" size="lg" disabled={isSubmitting} className="mt-1">
          {isSubmitting ? <Loader2 className="animate-spin" /> : "Send reset link"}
        </Button>
      </form>
      <div className="mt-6 border-t pt-5 text-center">
        <Link
          href="/staff/login"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-primary underline-offset-4 hover:underline"
        >
          <ArrowLeft className="size-4" />
          Back to sign in
        </Link>
      </div>
    </AuthPageShell>
  );
}
