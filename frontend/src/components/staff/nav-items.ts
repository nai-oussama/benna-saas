import type { LucideIcon } from "lucide-react";
import {
  BarChart3,
  BellRing,
  Building2,
  ChefHat,
  ClipboardList,
  CreditCard,
  LayoutDashboard,
  QrCode,
  Star,
  Tags,
  Users,
  UtensilsCrossed,
  Wallet,
} from "lucide-react";
import type { StaffRole } from "@/lib/api/types";

export interface StaffNavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  roles: StaffRole[];
}

// SYSTEM_ADMIN is deliberately excluded from every restaurant-scoped nav
// item below: it has no single restaurantId of its own (see schema
// docs), so these pages — which all resolve "my restaurant" from the
// current user — have nothing to scope to. Its own nav is the
// "All Restaurants" admin page instead.
const OPERATOR_ROLES: StaffRole[] = ["MANAGER", "OWNER"];
const ALL_RESTAURANT_ROLES: StaffRole[] = [
  "KITCHEN_STAFF",
  "SERVER",
  "MANAGER",
  "OWNER",
];

// The floor, as opposed to the pass. Kitchen Staff are excluded from the
// Service board for the same reason the API won't let them answer a table
// call: they can't leave the pass to walk to table 6.
const FLOOR_ROLES: StaffRole[] = ["SERVER", "MANAGER", "OWNER"];

// The pass. Servers are excluded from the Kitchen board — every button on
// it drives a transition the API forbids them (Accept/Prepare/Ready), so
// showing it would only offer a server work that 403s. What they need
// from the kitchen — which orders are ready to carry out — is on the
// Service board instead.
const KITCHEN_ROLES: StaffRole[] = ["KITCHEN_STAFF", "MANAGER", "OWNER"];

export const STAFF_NAV_ITEMS: StaffNavItem[] = [
  // First for everyone, because it's the server's home screen and servers
  // outnumber every other role in a restaurant.
  {
    href: "/staff/service",
    label: "Service",
    icon: BellRing,
    roles: FLOOR_ROLES,
  },
  {
    href: "/staff/kitchen",
    label: "Kitchen",
    icon: ChefHat,
    roles: KITCHEN_ROLES,
  },
  {
    href: "/staff/orders",
    label: "Orders",
    icon: ClipboardList,
    roles: ALL_RESTAURANT_ROLES,
  },
  {
    href: "/staff/tables",
    label: "Tables & QR",
    icon: QrCode,
    roles: OPERATOR_ROLES,
  },
  {
    href: "/staff/categories",
    label: "Categories",
    icon: Tags,
    roles: OPERATOR_ROLES,
  },
  {
    href: "/staff/menu",
    label: "Menu Items",
    icon: UtensilsCrossed,
    roles: OPERATOR_ROLES,
  },
  {
    href: "/staff/analytics",
    label: "Analytics",
    icon: BarChart3,
    roles: OPERATOR_ROLES,
  },
  {
    href: "/staff/reviews",
    label: "Reviews",
    icon: Star,
    roles: ALL_RESTAURANT_ROLES,
  },
  {
    href: "/staff/restaurant",
    label: "Restaurant",
    icon: Building2,
    roles: ALL_RESTAURANT_ROLES,
  },
  // The one exception to the SYSTEM_ADMIN rule above: this page picks a
  // restaurant explicitly instead of resolving "my restaurant" from the
  // user, so employee management works from the admin account too.
  {
    href: "/staff/team",
    label: "Staff Accounts",
    icon: Users,
    roles: ["MANAGER", "OWNER", "SYSTEM_ADMIN"],
  },
  // Owner-only, and last in their list: billing is not day-to-day work,
  // but it has to be somewhere obvious when the trial banner sends them
  // looking for it.
  {
    href: "/staff/subscription",
    label: "Subscription",
    icon: CreditCard,
    roles: ["OWNER"],
  },
  {
    href: "/staff/admin/restaurants",
    label: "All Restaurants",
    icon: LayoutDashboard,
    roles: ["SYSTEM_ADMIN"],
  },
  {
    href: "/staff/admin/payments",
    label: "Payments",
    icon: Wallet,
    roles: ["SYSTEM_ADMIN"],
  },
];
