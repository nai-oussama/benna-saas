import { api } from "./client";
import type { AuthenticatedUser, LoginResult } from "./types";

export interface RegisterInput {
  restaurantName: string;
  /**
   * Required by the API, and not only so somebody can be phoned: it is
   * the business-identity signal the one free trial is claimed against,
   * which is what stops a lapsed restaurant renewing its trial by
   * signing up again under a new email address.
   */
  restaurantPhone: string;
  restaurantAddress?: string;
  currency?: string;
  name: string;
  email: string;
  password: string;
}

/** What registration hands back — deliberately not a session. */
export interface RegistrationResult {
  email: string;
  verificationRequired: true;
}

export const authApi = {
  login: (email: string, password: string) =>
    api.post<LoginResult>("/auth/login", { email, password }),
  /**
   * Creates a restaurant and its first Owner, and signs nobody in: the
   * account cannot be used until the emailed link is clicked.
   *
   * Resolves the same way for an address that already has an account —
   * the backend refuses to say which, so nothing here may branch on it
   * either.
   */
  register: (data: RegisterInput) =>
    api.post<RegistrationResult>("/auth/register", data),
  me: (token: string) => api.get<AuthenticatedUser>("/auth/me", token),

  /**
   * Ends every session on this account server-side.
   *
   * Clearing localStorage alone only makes *this* browser forget the
   * token; the token itself stays valid until it expires, which is no
   * use to someone signing out because they think it was copied. The
   * caller must still clear local state regardless of what this
   * returns — see AuthProvider.logout.
   */
  logout: (token: string) => api.post<void>("/auth/logout", undefined, token),

  /**
   * Another copy of the confirmation email, by address.
   *
   * Takes no token because the account asking has none — that is the
   * state it's trying to escape. Always resolves, even for an address
   * with no account or one already verified, so the UI must not report
   * anything but "if that address needs a link, it's on its way".
   *
   * There is no `verifyEmail` call any more. Supabase's confirmation
   * link goes to Supabase, which confirms the address itself and
   * redirects the browser back to /staff/verify-email with a session in
   * the URL fragment — there is no token left for us to redeem.
   */
  resendVerification: (email: string) =>
    api.post<void>("/auth/resend-verification", { email }),

  /** Always resolves, even for an address with no account — the backend
   * deliberately doesn't say which, so the UI must not either. */
  forgotPassword: (email: string) =>
    api.post<void>("/auth/forgot-password", { email }),
  /**
   * Sets a new password and signs in with it.
   *
   * Authenticated, and takes no reset token. Supabase's recovery link
   * establishes a real session in the browser before this page is
   * reached, and *that* session is the proof of mailbox control — it
   * travels in the Authorization header like any other. All that is
   * left to send is the new password.
   */
  resetPassword: (password: string, token: string) =>
    api.post<LoginResult>("/auth/reset-password", { password }, token),
};
