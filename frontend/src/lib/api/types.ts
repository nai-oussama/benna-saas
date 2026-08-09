// Mirrors backend Prisma models/DTOs as they cross the wire. Decimal
// fields (price, total, lineTotal, revenue figures) serialize to JSON as
// numeric strings, never native numbers — see backend schema docs on why
// price is Prisma.Decimal. Always format them with lib/format.ts rather
// than doing arithmetic on the raw string.

export type StaffRole = "KITCHEN_STAFF" | "MANAGER" | "OWNER" | "SYSTEM_ADMIN";

export type TableStatus = "FREE" | "OCCUPIED";

export type OrderStatus =
  | "PENDING"
  | "ACCEPTED"
  | "PREPARING"
  | "READY"
  | "SERVED"
  | "PAID"
  | "CANCELLED";

export interface SafeUser {
  id: string;
  restaurantId: string | null;
  email: string;
  name: string;
  role: StaffRole;
  createdAt: string;
  updatedAt: string;
}

export interface LoginResult {
  accessToken: string;
  user: SafeUser;
}

export interface Restaurant {
  id: string;
  name: string;
  logoUrl: string | null;
  address: string | null;
  phone: string | null;
  themeColor: string | null;
  currency: string;
  openingHours: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
}

export interface Table {
  id: string;
  restaurantId: string;
  tableNumber: string;
  qrToken: string;
  status: TableStatus;
  createdAt: string;
  updatedAt: string;
}

export interface Category {
  id: string;
  restaurantId: string;
  name: string;
  displayOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface MenuItem {
  id: string;
  restaurantId: string;
  categoryId: string;
  name: string;
  description: string | null;
  price: string;
  imageUrl: string | null;
  available: boolean;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

// Customer-facing menu browsing shape (src/menu/menu.service.ts) — a
// narrower projection than the staff MenuItem/Category above.
export interface PublicMenuItem {
  id: string;
  name: string;
  description: string | null;
  price: string;
  imageUrl: string | null;
}

export interface PublicMenuCategory {
  id: string;
  name: string;
  items: PublicMenuItem[];
}

// Raw Prisma CartItem — what POST /cart/items and PATCH /cart/items/:id
// return (unlike GET /cart, which returns the enriched CartItemView
// below). The frontend always refetches the full cart after a mutation
// for a consistent view, so this is mostly used just to confirm success.
export interface CartItemRecord {
  id: string;
  customerSessionId: string;
  restaurantId: string;
  menuItemId: string;
  quantity: number;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CartItemView {
  id: string;
  menuItemId: string;
  name: string;
  price: string;
  imageUrl: string | null;
  quantity: number;
  notes: string | null;
  lineTotal: string;
  available: boolean;
}

export interface CartSummary {
  items: CartItemView[];
  totalPrice: string;
  itemCount: number;
}

export interface OrderItem {
  id: string;
  orderId: string;
  menuItemId: string;
  name: string;
  price: string;
  quantity: number;
  notes: string | null;
  createdAt: string;
}

export interface Order {
  id: string;
  restaurantId: string;
  tableId: string;
  customerSessionId: string;
  status: OrderStatus;
  total: string;
  items: OrderItem[];
  createdAt: string;
  updatedAt: string;
}

export interface TopSellingItem {
  menuItemId: string;
  name: string;
  quantitySold: number;
}

export interface ManagerDashboard {
  todaysRevenue: string;
  todaysOrdersCount: number;
  averageOrderValue: string;
  monthlyRevenue: string;
  bestSellingItems: TopSellingItem[];
  worstSellingItems: TopSellingItem[];
}

export interface Review {
  id: string;
  restaurantId: string;
  orderId: string;
  customerSessionId: string;
  rating: number;
  comment: string | null;
  createdAt: string;
}

export interface QrScanResult {
  restaurant: {
    id: string;
    name: string;
    logoUrl: string | null;
    themeColor: string | null;
    currency: string;
  };
  table: {
    id: string;
    tableNumber: string;
  };
}

// Order status transitions the backend accepts, mirrored client-side so
// the UI only offers buttons for moves that will actually succeed — see
// ALLOWED_TRANSITIONS in orders.service.ts. The API remains the source
// of truth/enforcement; this is presentation only.
export const ALLOWED_ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  PENDING: ["ACCEPTED", "CANCELLED"],
  ACCEPTED: ["PREPARING", "CANCELLED"],
  PREPARING: ["READY", "CANCELLED"],
  READY: ["SERVED"],
  SERVED: ["PAID"],
  PAID: [],
  CANCELLED: [],
};

export const KITCHEN_STAFF_ALLOWED_TARGETS: ReadonlySet<OrderStatus> = new Set([
  "ACCEPTED",
  "PREPARING",
  "READY",
]);
