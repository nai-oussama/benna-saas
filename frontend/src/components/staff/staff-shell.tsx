"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth/auth-context";
import { formatRole } from "@/lib/format";
import { cn } from "@/lib/utils";
import { STAFF_NAV_ITEMS } from "./nav-items";

export function StaffShell({ children }: { children: React.ReactNode }) {
  const { user, logout } = useAuth();
  const pathname = usePathname();
  const router = useRouter();

  const items = STAFF_NAV_ITEMS.filter(
    (item) => user && item.roles.includes(user.role),
  );

  function handleLogout() {
    logout();
    router.replace("/staff/login");
  }

  return (
    <div className="flex min-h-svh flex-1 flex-col md:flex-row">
      <aside className="flex shrink-0 flex-col border-b bg-card md:w-56 md:border-r md:border-b-0">
        <div className="px-4 py-4">
          <p className="font-heading text-sm font-semibold">Restaurant Staff</p>
          {user ? (
            <p className="mt-0.5 truncate text-xs text-muted-foreground">
              {user.name} · {formatRole(user.role)}
            </p>
          ) : null}
        </div>
        <nav className="flex gap-1 overflow-x-auto px-2 pb-2 md:flex-col md:overflow-visible md:px-2 md:pb-4">
          {items.map((item) => {
            const isActive = pathname.startsWith(item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "flex shrink-0 items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm font-medium whitespace-nowrap transition-colors",
                  isActive
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <Icon className="size-4" />
                {item.label}
              </Link>
            );
          })}
        </nav>
        <div className="mt-auto hidden px-2 pb-4 md:block">
          <Button
            variant="ghost"
            className="w-full justify-start gap-2 text-muted-foreground"
            onClick={handleLogout}
          >
            <LogOut className="size-4" />
            Sign out
          </Button>
        </div>
      </aside>
      <main className="flex flex-1 flex-col overflow-x-hidden">
        <div className="flex items-center justify-end border-b px-4 py-2 md:hidden">
          <Button
            variant="ghost"
            size="sm"
            className="gap-2 text-muted-foreground"
            onClick={handleLogout}
          >
            <LogOut className="size-4" />
            Sign out
          </Button>
        </div>
        <div className="flex-1 p-4 md:p-6">{children}</div>
      </main>
    </div>
  );
}
