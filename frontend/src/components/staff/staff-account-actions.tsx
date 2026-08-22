"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { KeyRound, Loader2, LogIn, Mail, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ConfirmActionDialog } from "@/components/staff/confirm-action-dialog";
import { ApiError } from "@/lib/api/client";
import { staffUsersApi } from "@/lib/api/staff-users";
import type { SafeUser } from "@/lib/api/types";
import { useAuth } from "@/lib/auth/auth-context";
import { formatRole } from "@/lib/format";

const MIN_PASSWORD_LENGTH = 8;

/**
 * What an Owner can do to one of their staff accounts, beyond deleting
 * it: mail them a reset link, set their password outright, or open the
 * dashboard as them.
 *
 * Every action here is also enforced server-side
 * (StaffCredentialsController) — the props below only decide what to
 * render, never what's allowed.
 */
export function StaffAccountActions({
  restaurantId,
  token,
  member,
  canManage,
  canImpersonate,
  onRemoved,
}: {
  restaurantId: string;
  token: string;
  member: SafeUser;
  /** False for accounts this actor may not touch — an Owner's own row,
   * or a Manager looking at another Manager. */
  canManage: boolean;
  /** Owner and System Admin only: a Manager may restore a Server's
   * access but not be seen to act as one. */
  canImpersonate: boolean;
  onRemoved: () => void;
}) {
  if (!canManage) {
    return null;
  }

  return (
    <div className="flex items-center justify-end gap-0.5">
      {canImpersonate ? (
        <ImpersonateAction
          restaurantId={restaurantId}
          token={token}
          member={member}
        />
      ) : null}
      <SendResetEmailAction
        restaurantId={restaurantId}
        token={token}
        member={member}
      />
      <SetPasswordAction
        restaurantId={restaurantId}
        token={token}
        member={member}
      />
      <RemoveAction
        restaurantId={restaurantId}
        token={token}
        member={member}
        onRemoved={onRemoved}
      />
    </div>
  );
}

interface ActionProps {
  restaurantId: string;
  token: string;
  member: SafeUser;
}

function ImpersonateAction({ restaurantId, token, member }: ActionProps) {
  const { startImpersonating } = useAuth();
  const router = useRouter();
  const [isWorking, setIsWorking] = useState(false);

  async function handleConfirm() {
    setIsWorking(true);
    try {
      const result = await staffUsersApi.impersonate(
        restaurantId,
        member.id,
        token,
      );
      // Parks the Owner's own session before adopting the new one, so
      // "Return to my account" needs no password — see AuthProvider.
      startImpersonating(result);
      toast.success(`Signed in as ${member.name}`);
      router.replace("/staff");
    } catch (err) {
      toast.error(
        err instanceof ApiError
          ? err.message
          : "Couldn't open that account. Please try again.",
      );
    } finally {
      setIsWorking(false);
    }
  }

  return (
    <ConfirmActionDialog
      triggerContent={
        <>
          {isWorking ? <Loader2 className="animate-spin" /> : <LogIn />}
          <span className="sr-only">Sign in as {member.name}</span>
        </>
      }
      title={`Sign in as ${member.name}?`}
      description={`You'll see the dashboard exactly as a ${formatRole(member.role)} does, and anything you do will be recorded as them. A banner stays on screen until you return to your own account.`}
      confirmLabel="Sign in as them"
      destructive={false}
      onConfirm={handleConfirm}
    />
  );
}

function SendResetEmailAction({ restaurantId, token, member }: ActionProps) {
  const [isSending, setIsSending] = useState(false);

  async function handleConfirm() {
    setIsSending(true);
    try {
      const result = await staffUsersApi.sendPasswordReset(
        restaurantId,
        member.id,
        token,
      );

      if (result.emailed) {
        toast.success(`Reset link sent to ${result.email}`);
      } else {
        // The link exists and works; it just didn't get posted. Saying so
        // beats a success toast for an email that will never arrive.
        toast.warning(
          `The link was created but couldn't be emailed to ${result.email}. Check the mail settings, or set a password directly instead.`,
        );
      }
    } catch (err) {
      toast.error(
        err instanceof ApiError
          ? err.message
          : "Couldn't send the email. Please try again.",
      );
    } finally {
      setIsSending(false);
    }
  }

  return (
    <ConfirmActionDialog
      triggerContent={
        <>
          {isSending ? <Loader2 className="animate-spin" /> : <Mail />}
          <span className="sr-only">Email a reset link to {member.name}</span>
        </>
      }
      title="Email a password reset link?"
      description={`${member.name} will get a link at ${member.email} to set a new password. It works once and expires in an hour. Their current password keeps working until they use it.`}
      confirmLabel="Send link"
      destructive={false}
      onConfirm={handleConfirm}
    />
  );
}

function SetPasswordAction({ restaurantId, token, member }: ActionProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  function handleOpenChange(open: boolean) {
    setIsOpen(open);
    if (open) {
      setPassword("");
      setError(null);
    }
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setIsSaving(true);
    try {
      await staffUsersApi.setPassword(
        restaurantId,
        member.id,
        password,
        token,
      );
      toast.success(`Password updated for ${member.name}`);
      setIsOpen(false);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Couldn't update the password. Please try again.",
      );
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <Dialog open={isOpen} onOpenChange={handleOpenChange}>
      <DialogTrigger
        render={<Button variant="ghost" size="icon-sm" />}
        aria-label={`Set a password for ${member.name}`}
        title="Set a password"
      >
        <KeyRound />
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Set a password for {member.name}</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`password-${member.id}`}>New password</Label>
            <Input
              id={`password-${member.id}`}
              type="password"
              required
              autoComplete="new-password"
              minLength={MIN_PASSWORD_LENGTH}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              At least {MIN_PASSWORD_LENGTH} characters. Share it with{" "}
              {member.name} — they sign in with {member.email} and this
              password. Anyone currently signed in to this account is signed
              out.
            </p>
          </div>
          {error ? (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}
          <DialogFooter>
            <Button type="submit" disabled={isSaving}>
              {isSaving ? <Loader2 className="animate-spin" /> : null}
              Set password
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RemoveAction({
  restaurantId,
  token,
  member,
  onRemoved,
}: ActionProps & { onRemoved: () => void }) {
  const [isDeleting, setIsDeleting] = useState(false);

  async function handleConfirm() {
    setIsDeleting(true);
    try {
      await staffUsersApi.remove(restaurantId, member.id, token);
      toast.success("Account removed");
      onRemoved();
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : "Failed to remove the account.",
      );
    } finally {
      setIsDeleting(false);
    }
  }

  return (
    <ConfirmActionDialog
      triggerContent={
        <>
          {isDeleting ? <Loader2 className="animate-spin" /> : <Trash2 />}
          <span className="sr-only">Remove {member.name}</span>
        </>
      }
      title="Remove this account?"
      description={`${member.name} will lose access immediately. This can't be undone.`}
      confirmLabel="Remove"
      onConfirm={handleConfirm}
    />
  );
}
