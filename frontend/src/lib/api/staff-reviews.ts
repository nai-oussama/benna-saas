import { api } from "./client";
import type { Review } from "./types";

export const staffReviewsApi = {
  list: (restaurantId: string, token: string) =>
    api.get<Review[]>(`/restaurants/${restaurantId}/reviews`, token),
};
