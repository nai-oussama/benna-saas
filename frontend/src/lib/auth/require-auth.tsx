"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { Loader2 } from "lucide-react";
import { useAuth } from "@/lib/auth/auth-context";
import type { StaffRole } from "@/lib/api/types";

/**
 * Wraps the entire /staff subtree (see app/staff/layout.tsx): redirects
 * to /staff/login when there's no authenticated user. Per-page role
 * restrictions are a separate, narrower concern — see RoleGate below.
 */
export function RequireAuth({ children }: { children: React.ReactNode }) {
  const { user, isLoading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!isLoading && !user) {
      router.replace("/staff/login");
    }
  }, [isLoading, user, router]);

  if (isLoading) {
    return (
      <div className="flex flex-1 items-center justify-center py-24">
        <Loader2 className="size-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!user) {
    // Redirect above is in flight; render nothing rather than flash
    // protected content.
    return null;
  }

  return <>{children}</>;
}

/**
 * Restricts a page/section to specific staff roles, e.g. the Manager
 * Dashboard being Manager/Owner/Admin-only per PROJECT_REQUIREMENTS.md.
 * Purely a UI convenience — the API enforces the real restriction via
 * @Roles() guards regardless of what the frontend shows.
 */
export function RoleGate({
  roles,
  children,
  fallback,
}: {
  roles: StaffRole[];
  children: React.ReactNode;
  fallback?: React.ReactNode;
}) {
  const { user } = useAuth();

  if (!user || !roles.includes(user.role)) {
    return (
      fallback ?? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 py-24 text-center">
          <p className="text-sm font-medium">You don&apos;t have access to this page.</p>
          <p className="text-sm text-muted-foreground">
            This section is restricted to a different staff role.
          </p>
        </div>
      )
    );
  }

  return <>{children}</>;
}
