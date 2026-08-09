import { api, ApiError } from "./client";
import type { Review } from "./types";

export const customerReviewsApi = {
  create: (orderId: string, rating: number, comment?: string) =>
    api.post<Review>(`/orders/${orderId}/review`, { rating, comment }),
  // Returns null (rather than throwing) when no review exists yet for
  // this order — the backend 404s in that case, which is an expected,
  // routine outcome here (not an error state the caller needs to handle).
  findMine: async (orderId: string): Promise<Review | null> => {
    try {
      return await api.get<Review>(`/orders/${orderId}/review`);
    } catch (error) {
      if (error instanceof ApiError && error.statusCode === 404) {
        return null;
      }
      throw error;
    }
  },
};
