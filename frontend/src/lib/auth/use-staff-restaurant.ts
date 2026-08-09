import { useAuth } from "@/lib/auth/auth-context";

/**
 * Every staff page except /staff/admin/restaurants operates on "my
 * restaurant" — this returns the current staff user's restaurantId.
 * Only SYSTEM_ADMIN can have a null restaurantId (see schema docs), and
 * the nav never links a SYSTEM_ADMIN into these restaurant-scoped pages,
 * so hitting the null case here would mean a direct URL visit outside
 * the intended flow.
 */
export function useStaffRestaurantId(): string {
  const { user } = useAuth();

  if (!user?.restaurantId) {
    throw new Error(
      "This page requires a staff user scoped to a specific restaurant.",
    );
  }

  return user.restaurantId;
}
