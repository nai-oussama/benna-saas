import { api } from "./client";
import type { LoginResult, SafeUser } from "./types";

export const authApi = {
  login: (email: string, password: string) =>
    api.post<LoginResult>("/auth/login", { email, password }),
  me: (token: string) => api.get<SafeUser>("/auth/me", token),
};
