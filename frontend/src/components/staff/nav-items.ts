import type { LucideIcon } from "lucide-react";
import {
  BarChart3,
  Building2,
  ChefHat,
  ClipboardList,
  LayoutDashboard,
  QrCode,
  Star,
  Tags,
  UtensilsCrossed,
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
  "MANAGER",
  "OWNER",
];

export const STAFF_NAV_ITEMS: StaffNavItem[] = [
  {
    href: "/staff/kitchen",
    label: "Kitchen",
    icon: ChefHat,
    roles: ALL_RESTAURANT_ROLES,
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
  {
    href: "/staff/admin/restaurants",
    label: "All Restaurants",
    icon: LayoutDashboard,
    roles: ["SYSTEM_ADMIN"],
  },
];
