"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth/auth-context";
import { formatRole } from "@/lib/format";
import { cn } from "@/lib/utils";
import { STAFF_NAV_ITEMS } from "./nav-items";
import { SessionBanners } from "./session-banners";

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
      <aside className="flex shrink-0 flex-col bg-sidebar text-sidebar-foreground md:w-60">
        <div className="flex items-center gap-2.5 px-4 py-4">
          <Image
            src="/brand/benna-mark.svg"
            alt=""
            aria-hidden
            width={32}
            height={32}
            className="size-8 shrink-0 rounded-lg"
          />
          <div className="min-w-0">
            <p className="font-heading text-sm font-semibold">Benna Staff</p>
            {user ? (
              <p className="mt-0.5 truncate text-xs text-sidebar-foreground/60">
                {user.name} · {formatRole(user.role)}
              </p>
            ) : null}
          </div>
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
                    ? "bg-sidebar-primary text-sidebar-primary-foreground"
                    : "text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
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
            className="w-full justify-start gap-2 text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
            onClick={handleLogout}
          >
            <LogOut className="size-4" />
            Sign out
          </Button>
        </div>
      </aside>
      <main className="flex flex-1 flex-col overflow-x-hidden bg-muted/30">
        <div className="flex items-center justify-between border-b bg-sidebar px-4 py-2.5 text-sidebar-foreground md:hidden">
          <div className="flex items-center gap-2">
            <Image
              src="/brand/benna-mark.svg"
              alt=""
              aria-hidden
              width={24}
              height={24}
              className="size-6 shrink-0 rounded-md"
            />
            <span className="font-heading text-sm font-semibold">
              Benna Staff
            </span>
          </div>
          <Button
            variant="ghost"
            size="sm"
            className="gap-2 text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
            onClick={handleLogout}
          >
            <LogOut className="size-4" />
            Sign out
          </Button>
        </div>
        <SessionBanners />
        <div className="flex-1 p-4 md:p-6">{children}</div>
      </main>
    </div>
  );
}
