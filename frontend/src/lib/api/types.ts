// Mirrors backend Prisma models/DTOs as they cross the wire. Decimal
// fields (price, total, lineTotal, revenue figures) serialize to JSON as
// numeric strings, never native numbers — see backend schema docs on why
// price is Prisma.Decimal. Always format them with lib/format.ts rather
// than doing arithmetic on the raw string.

export type StaffRole =
  | "KITCHEN_STAFF"
  | "SERVER"
  | "MANAGER"
  | "OWNER"
  | "SYSTEM_ADMIN";

/** The roles employee management can hand out — Owner comes from
 * registration and System Admin is provisioned out-of-band. */
export type AssignableStaffRole = Extract<
  StaffRole,
  "MANAGER" | "SERVER" | "KITCHEN_STAFF"
>;

/** Roles a restaurant may hold more than one account of. Manager and
 * Kitchen Staff are single shared logins; every server signs in as
 * themselves so Order.servedById names a person. Mirrors
 * backend src/users/staff-roles.ts. */
export const MULTI_SEAT_ROLES: ReadonlySet<StaffRole> = new Set(["SERVER"]);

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
  /** When the address was confirmed via the emailed link, or null if it
   * hasn't been. Null means the account is locked out entirely — it
   * can't sign in and can't reach a protected route — so in practice
   * every user the dashboard sees has this set. */
  emailVerifiedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** What GET /auth/me returns: the signed-in user plus how they signed in.
 * `impersonatedBy` is the id of the Owner who opened this session with
 * "sign in as", and null for an ordinary sign-in. */
export interface AuthenticatedUser extends SafeUser {
  impersonatedBy: string | null;
}

/**
 * What a successful sign-in returns.
 *
 * `accessToken` keeps its name and its meaning — the bearer token for
 * API calls — even though Supabase now issues it rather than our API.
 * The two new fields are what let the browser keep a session alive past
 * that token's much shorter life: it lasts an hour, where the old
 * self-signed ones lasted twelve. Both are optional because an
 * impersonation token has neither: a borrowed session is deliberately
 * unrefreshable (see ImpersonationTokenService).
 */
export interface LoginResult {
  accessToken: string;
  /** Absent on impersonation, which cannot be refreshed by design. */
  refreshToken?: string;
  /** Unix seconds, so a client can refresh before rather than after. */
  expiresAt?: number;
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
  description: string | null;
  cuisine: string | null;
  coverImageUrl: string | null;
  latitude: number | null;
  longitude: number | null;
  /** The restaurant's own choice for its public listing: true advertises
   * delivery, false (the default) is showcase-only. */
  deliveryEnabled: boolean;
  createdAt: string;
  updatedAt: string;
}

// Public discovery shapes (src/discovery/discovery.service.ts) — what an
// unauthenticated visitor sees before scanning any table QR code.
export interface RestaurantSummary {
  id: string;
  name: string;
  description: string | null;
  cuisine: string | null;
  address: string | null;
  logoUrl: string | null;
  coverImageUrl: string | null;
  currency: string;
  /** True when the restaurant advertises delivery; false means it's listed
   * to show its menu only. */
  deliveryEnabled: boolean;
  /** Mean review score to 1 decimal, or null when never reviewed. */
  rating: number | null;
  reviewCount: number;
  /** Kilometres from the visitor, or null when either side has no coordinates. */
  distanceKm: number | null;
}

export interface PublicReview {
  id: string;
  rating: number;
  comment: string | null;
  createdAt: string;
}

export interface RestaurantProfile extends RestaurantSummary {
  phone: string | null;
  openingHours: Record<string, unknown> | null;
  latitude: number | null;
  longitude: number | null;
  menu: PublicMenuCategory[];
  reviews: PublicReview[];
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
  /** Non-null on every item this app can see, though the column itself
   * is nullable: it only goes null for a *soft-deleted* item whose
   * category was deleted afterwards (backend schema, `onDelete: SetNull`),
   * and every staff and customer endpoint filters `deletedAt: null`. */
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

/** How the order reached the kitchen. DINE_IN came from a QR scan at a
 * table; DELIVERY came from the public listing with no scan at all. */
export type OrderType = "DINE_IN" | "DELIVERY";

export interface Order {
  id: string;
  restaurantId: string;
  type: OrderType;
  /** Null on delivery orders — there was no table and no scan. */
  tableId: string | null;
  customerSessionId: string | null;
  /** Delivery orders only: who to call and where to take it. */
  customerName: string | null;
  customerPhone: string | null;
  deliveryAddress: string | null;
  status: OrderStatus;
  total: string;
  /** Who carried this order to the table. Null until it reaches Served —
   * and once set, it's set for good: the backend writes it in the same
   * conditional update that wins the Ready -> Served transition, so a
   * second server can never overwrite it. */
  servedById: string | null;
  servedAt: string | null;
  items: OrderItem[];
  createdAt: string;
  updatedAt: string;
}

/** A table asking for a person — raised from the customer app, answered
 * from the staff Service board. ACKNOWLEDGED is terminal; a table that
 * needs the server again raises a new call. */
export type ServerCallStatus = "OPEN" | "ACKNOWLEDGED";

export interface ServerCall {
  id: string;
  restaurantId: string;
  tableId: string;
  tableNumber: string;
  status: ServerCallStatus;
  /** The server who claimed it, once someone has. */
  acknowledgedByName: string | null;
  acknowledgedAt: string | null;
  createdAt: string;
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

/**
 * Per-role limits on top of the transitions above, mirroring
 * ROLE_ALLOWED_TARGETS in the backend's orders.service.ts. A role absent
 * from this map (Manager, Owner, System Admin) may make any transition
 * the table allows. Presentation only — the API enforces the real rule.
 */
export const ROLE_ALLOWED_ORDER_TARGETS: Partial<
  Record<StaffRole, ReadonlySet<OrderStatus>>
> = {
  KITCHEN_STAFF: new Set(["ACCEPTED", "PREPARING", "READY"]),
  // Servers own the floor end: carry it out, then settle up.
  SERVER: new Set(["SERVED", "PAID"]),
};

// ---------------------------------------------------------------------
// Billing: the PRO plan, the trial, and manual EDahabia payments.
// ---------------------------------------------------------------------

export type SubscriptionStatus = "TRIAL" | "ACTIVE" | "EXPIRED" | "SUSPENDED";

export type PaymentStatus = "PENDING" | "APPROVED" | "REJECTED";

/** The plan and where to send the money. `price` is a plain number, not a
 * Decimal string: it is a price list, not a ledger entry. */
export interface Plan {
  code: "PRO";
  price: number;
  currency: string;
  periodMonths: number;
  trialDays: number;
  method: "EDAHABIA";
  instructions: {
    accountName: string;
    accountNumber: string;
    notes: string | null;
    supportContact: string | null;
  };
}

/**
 * A submitted payment. `amount` is a Decimal-as-string like every other
 * money value here; there is deliberately no URL for the receipt — it is
 * fetched by payment id through an authorized endpoint, never linked.
 */
export interface Payment {
  id: string;
  restaurantId: string;
  subscriptionId: string;
  amount: string;
  currency: string;
  method: "EDAHABIA";
  status: PaymentStatus;
  periodMonths: number;
  transactionReference: string | null;
  hasProof: boolean;
  proofMimeType: string;
  proofBytes: number;
  submittedAt: string;
  reviewedAt: string | null;
  rejectionReason: string | null;
}

export interface AdminPayment extends Payment {
  restaurant: { id: string; name: string; phone: string | null };
  submittedBy: { id: string; name: string; email: string } | null;
  reviewedBy: { id: string; name: string; email: string } | null;
}

/**
 * The Owner's subscription page in one object. `status`, `entitled` and
 * `daysRemaining` are computed server-side against the server's clock —
 * never recompute them here from the dates, or a phone whose time is
 * wrong will disagree with the API about whether the restaurant works.
 */
export interface Subscription {
  restaurantId: string;
  plan: "PRO";
  status: SubscriptionStatus;
  entitled: boolean;
  daysRemaining: number;
  trialStartedAt: string | null;
  trialEndsAt: string | null;
  trialGranted: boolean;
  startedAt: string | null;
  expiresAt: string | null;
  amountDue: number;
  currency: string;
  pendingPayment: Payment | null;
  latestPayment: Payment | null;
}

/** One row of the platform's billing overview. */
export interface AdminSubscription {
  restaurantId: string;
  restaurantName: string;
  phone: string | null;
  plan: "PRO";
  status: SubscriptionStatus;
  entitled: boolean;
  daysRemaining: number;
  trialStartedAt: string | null;
  trialEndsAt: string | null;
  startedAt: string | null;
  expiresAt: string | null;
  pendingPayments: number;
}

export type SubscriptionEventType =
  | "TRIAL_STARTED"
  | "TRIAL_DENIED"
  | "TRIAL_EXPIRED"
  | "PAYMENT_SUBMITTED"
  | "PAYMENT_APPROVED"
  | "PAYMENT_REJECTED"
  | "SUBSCRIPTION_ACTIVATED"
  | "SUBSCRIPTION_EXPIRED"
  | "SUBSCRIPTION_SUSPENDED"
  | "SUBSCRIPTION_REINSTATED";

/** One row of the append-only audit trail. */
export interface SubscriptionEvent {
  id: string;
  restaurantId: string;
  subscriptionId: string | null;
  paymentId: string | null;
  type: SubscriptionEventType;
  actorId: string | null;
  actorEmail: string | null;
  actorRole: StaffRole | null;
  detail: string | null;
  createdAt: string;
}
