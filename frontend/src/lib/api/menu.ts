import { api } from "./client";
import type { PublicMenuCategory } from "./types";

export const menuApi = {
  getMenu: (search?: string) => {
    const query = search?.trim() ? `?search=${encodeURIComponent(search.trim())}` : "";
    return api.get<PublicMenuCategory[]>(`/menu${query}`);
  },
};
