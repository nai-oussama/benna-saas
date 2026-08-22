"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { ApiError } from "@/lib/api/client";
import {
  authApi,
  type RegisterInput,
  type RegistrationResult,
} from "@/lib/api/auth";
import type { LoginResult, SafeUser } from "@/lib/api/types";

const STORAGE_KEY = "restaurant_saas.staff_auth";

/**
 * Where an Owner's own session is parked while they're signed in as one
 * of their staff. Separate key, so "return to my account" is a restore
 * rather than a second sign-in — an Owner checking the kitchen view
 * shouldn't have to retype their password to get back out.
 *
 * The borrowed session is the one under STORAGE_KEY, i.e. the one every
 * API call already uses; nothing else in the app needs to know.
 */
const IMPERSONATOR_STORAGE_KEY = "restaurant_saas.staff_auth.impersonator";

interface StoredAuth {
  accessToken: string;
  user: SafeUser;
}

interface AuthContextValue {
  user: SafeUser | null;
  token: string | null;
  /** True until the initial localStorage read + /auth/me revalidation finishes. */
  isLoading: boolean;
  /** The Owner behind a "sign in as" session, or null in an ordinary
   * one. Drives the banner, and its presence is what makes
   * stopImpersonating() available. */
  impersonator: SafeUser | null;
  login: (email: string, password: string) => Promise<SafeUser>;
  /** Creates the account and returns what the backend will say about
   * it. Starts no session — verification is mandatory. */
  register: (input: RegisterInput) => Promise<RegistrationResult>;
  /** Signs in with a token obtained somewhere other than the login form
   * — today, the one handed back by redeeming a password-reset link. */
  adoptSession: (result: LoginResult) => SafeUser;
  /** Adopts a token minted by the impersonate endpoint, parking the
   * current session so it can be returned to. */
  startImpersonating: (result: LoginResult) => SafeUser;
  /** Restores the parked session. No-op when not impersonating. */
  stopImpersonating: () => SafeUser | null;
  /** Re-reads the current user from the API — after verifying an email,
   * say, so the banner clears without a reload. */
  refreshUser: () => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function readStored(key: string): StoredAuth | null {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as StoredAuth) : null;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<SafeUser | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [impersonator, setImpersonator] = useState<StoredAuth | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const persistSession = useCallback((result: LoginResult) => {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ accessToken: result.accessToken, user: result.user }),
    );
    setToken(result.accessToken);
    setUser(result.user);
    return result.user;
  }, []);

  const clearSession = useCallback(() => {
    window.localStorage.removeItem(STORAGE_KEY);
    window.localStorage.removeItem(IMPERSONATOR_STORAGE_KEY);
    setToken(null);
    setUser(null);
    setImpersonator(null);
  }, []);

  const restoreImpersonator = useCallback(
    (parked: StoredAuth) => {
      window.localStorage.removeItem(IMPERSONATOR_STORAGE_KEY);
      setImpersonator(null);
      return persistSession({
        accessToken: parked.accessToken,
        user: parked.user,
      });
    },
    [persistSession],
  );

  useEffect(() => {
    const stored = readStored(STORAGE_KEY);
    if (!stored) {
      // Reading localStorage is why this needs to be an effect at all —
      // it doesn't exist during SSR, so isLoading must start true on
      // both server and client to keep hydration consistent (a lazy
      // useState initializer would read localStorage during the server
      // render too and mismatch). This branch simply has nothing async
      // left to do once that read comes back empty.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setIsLoading(false);
      return;
    }

    // Revalidate against the server rather than trusting the cached user
    // indefinitely — a deleted/deactivated staff account or an expired
    // token must lose access on the next load, not just eventually.
    const parked = readStored(IMPERSONATOR_STORAGE_KEY);
    setToken(stored.accessToken);
    setUser(stored.user);
    setImpersonator(parked);

    authApi
      .me(stored.accessToken)
      .then((freshUser) => {
        setUser(freshUser);
      })
      .catch((error) => {
        if (!(error instanceof ApiError) || error.statusCode !== 401) {
          return;
        }

        // A "sign in as" token expires after an hour, well inside a
        // shift. Dropping the Owner at the login screen for that would
        // punish them for looking at the kitchen view, so fall back to
        // their own session — which is sitting right here — instead.
        if (parked) {
          restoreImpersonator(parked);
          return;
        }

        clearSession();
      })
      .finally(() => setIsLoading(false));
  }, [clearSession, restoreImpersonator]);

  const login = useCallback(
    async (email: string, password: string) =>
      persistSession(await authApi.login(email, password)),
    [persistSession],
  );

  // Registration deliberately does *not* start a session: the new
  // account is unverified and cannot reach anything until the emailed
  // link is clicked, so there is nothing to persist. The caller shows a
  // "check your inbox" screen instead of navigating to the dashboard.
  const register = useCallback(
    (input: RegisterInput) => authApi.register(input),
    [],
  );

  const startImpersonating = useCallback(
    (result: LoginResult) => {
      const current = readStored(STORAGE_KEY);

      // Park the caller's own session first, so a failure between the
      // two writes leaves them impersonating with a way back rather than
      // stranded in a borrowed account.
      if (current) {
        window.localStorage.setItem(
          IMPERSONATOR_STORAGE_KEY,
          JSON.stringify(current),
        );
        setImpersonator(current);
      }

      return persistSession(result);
    },
    [persistSession],
  );

  const stopImpersonating = useCallback(() => {
    const parked = readStored(IMPERSONATOR_STORAGE_KEY);
    return parked ? restoreImpersonator(parked) : null;
  }, [restoreImpersonator]);

  const refreshUser = useCallback(async () => {
    if (!token) {
      return;
    }

    try {
      setUser(await authApi.me(token));
    } catch {
      // A refresh is a convenience — the banner staying up for one more
      // navigation is not worth signing anybody out over. A genuinely
      // dead token is caught by the next real request either way.
    }
  }, [token]);

  const logout = useCallback(() => {
    // Fire-and-forget, and local state is cleared either way.
    //
    // The server call is what actually ends the session — without it,
    // "sign out" only makes this browser forget a token that keeps
    // working elsewhere for the rest of its twelve hours. But it must
    // not be able to *prevent* signing out: an expired token, a dropped
    // connection or an offline laptop would otherwise strand someone in
    // a session they have asked to leave. So the local clear is
    // unconditional and the revocation is best-effort.
    //
    // A borrowed "sign in as" session is refused by the API (it would
    // sign the real employee out); the banner's "return to my account"
    // is the exit for that, and the 403 here is harmless.
    const current = token;
    if (current) {
      void authApi.logout(current).catch(() => {
        // Nothing useful to say or do — see above.
      });
    }

    clearSession();
  }, [clearSession, token]);

  const value = useMemo(
    () => ({
      user,
      token,
      isLoading,
      impersonator: impersonator?.user ?? null,
      login,
      register,
      adoptSession: persistSession,
      startImpersonating,
      stopImpersonating,
      refreshUser,
      logout,
    }),
    [
      user,
      token,
      isLoading,
      impersonator,
      login,
      register,
      persistSession,
      startImpersonating,
      stopImpersonating,
      refreshUser,
      logout,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return ctx;
}
