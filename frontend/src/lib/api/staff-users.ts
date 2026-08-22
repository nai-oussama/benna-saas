import { api } from "./client";
import type { AssignableStaffRole, LoginResult, SafeUser } from "./types";

export interface CreateStaffUserInput {
  email: string;
  password: string;
  name: string;
  role: AssignableStaffRole;
}

export interface StaffPasswordResetResult {
  email: string;
  /** False when the backend has no Resend key configured, or the
   * provider rejected the message. The reset link exists either way —
   * in that case it's in the server log rather than an inbox. */
  emailed: boolean;
}

/**
 * Employee management, nested under the owning restaurant like tables —
 * the backend re-checks that :restaurantId is the caller's own (SYSTEM_ADMIN
 * excepted, which is why the admin console can pass any restaurant's id).
 */
export const staffUsersApi = {
  list: (restaurantId: string, token: string) =>
    api.get<SafeUser[]>(`/restaurants/${restaurantId}/staff`, token),
  create: (
    restaurantId: string,
    data: CreateStaffUserInput,
    token: string,
  ) => api.post<SafeUser>(`/restaurants/${restaurantId}/staff`, data, token),
  remove: (restaurantId: string, id: string, token: string) =>
    api.delete<void>(`/restaurants/${restaurantId}/staff/${id}`, token),

  /** Mails this employee a reset link, naming the Owner who sent it. */
  sendPasswordReset: (restaurantId: string, id: string, token: string) =>
    api.post<StaffPasswordResetResult>(
      `/restaurants/${restaurantId}/staff/${id}/password-reset-email`,
      undefined,
      token,
    ),
  /** Sets the password outright — the in-person alternative to mailing a
   * link, and the only option when the address on the account is wrong.
   * Signs out whoever was using the old password. */
  setPassword: (
    restaurantId: string,
    id: string,
    password: string,
    token: string,
  ) =>
    api.patch<SafeUser>(
      `/restaurants/${restaurantId}/staff/${id}/password`,
      { password },
      token,
    ),
  /** "Sign in as": a short-lived token for this employee's account,
   * carrying their role and no more. Owner/System Admin only. */
  impersonate: (restaurantId: string, id: string, token: string) =>
    api.post<LoginResult>(
      `/restaurants/${restaurantId}/staff/${id}/impersonate`,
      undefined,
      token,
    ),
};
