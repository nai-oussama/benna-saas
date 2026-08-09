import { api } from "./client";
import type { ManagerDashboard } from "./types";

export const analyticsApi = {
  getDashboard: (restaurantId: string, token: string) =>
    api.get<ManagerDashboard>(
      `/restaurants/${restaurantId}/analytics/dashboard`,
      token,
    ),
};
