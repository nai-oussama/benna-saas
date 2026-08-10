"use client";

import Link from "next/link";
import { TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * Catches render errors anywhere under /staff/(dashboard) — most notably
 * useStaffRestaurantId() throwing when a SYSTEM_ADMIN (who has no single
 * restaurantId) follows a direct link into a restaurant-scoped page the
 * nav never actually points them at. Without this boundary that throw
 * would otherwise crash the whole page.
 */
export default function StaffDashboardError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 py-24 text-center">
      <div className="flex size-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
        <TriangleAlert className="size-6" />
      </div>
      <div>
        <p className="font-medium">This page isn&apos;t available</p>
        <p className="mt-1 max-w-xs text-sm text-muted-foreground">
          Something went wrong loading this section.
        </p>
      </div>
      <div className="flex gap-2">
        <Button variant="outline" onClick={reset}>
          Try again
        </Button>
        <Button nativeButton={false} render={<Link href="/staff" />}>
          Back to dashboard
        </Button>
      </div>
    </div>
  );
}
