"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { useAuth } from "@/lib/auth/auth-context";

const DEFAULT_ROUTE_BY_ROLE: Record<string, string> = {
  KITCHEN_STAFF: "/staff/kitchen",
  // A server signs in mid-shift with a table already waiting on them, so
  // they land on the Service board rather than an order history.
  SERVER: "/staff/service",
  MANAGER: "/staff/orders",
  OWNER: "/staff/orders",
  SYSTEM_ADMIN: "/staff/admin/restaurants",
};

export default function StaffIndexPage() {
  const { user } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (user) {
      router.replace(DEFAULT_ROUTE_BY_ROLE[user.role] ?? "/staff/orders");
    }
  }, [user, router]);

  return (
    <div className="flex flex-1 items-center justify-center py-24">
      <Loader2 className="size-6 animate-spin text-muted-foreground" />
    </div>
  );
}
