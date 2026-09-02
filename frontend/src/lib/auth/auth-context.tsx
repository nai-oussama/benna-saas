"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ApiError } from "@/lib/api/client";
import {
  authApi,
  type RegisterInput,
  type RegistrationResult,
} from "@/lib/api/auth";
import { getSupabaseClient } from "@/lib/supabase/client";
import type { LoginResult, SafeUser } from "@/lib/api/types";

/**
 * Where a borrowed "sign in as" session lives.
 *
 * Only impersonation is stored by this app now. An ordinary session is
 * the Supabase client's business — it persists and refreshes it under
 * its own key — and duplicating it here would create a second copy that
 * could disagree with the first.
 *
 * An impersonation token is different in kind: it is signed by our API,
 * not by Supabase, so the Supabase client knows nothing about it and
 * cannot refresh it. That is deliberate (see ImpersonationTokenService)
 * and it is why this one has to be kept by hand.
 */
const IMPERSONATION_STORAGE_KEY = "restaurant_saas.staff_impersonation";

interface StoredImpersonation {
  accessToken: string;
  user: SafeUser;
}

interface AuthContextValue {
  user: SafeUser | null;
  /**
   * The bearer token for API calls, exposed synchronously so that every
   * existing call site keeps working unchanged. Kept current by the
   * Supabase auth listener, which fires on every refresh.
   *
   * For the WebSocket, use `getAccessToken()` instead — see below.
   */
  token: string | null;
  /**
   * The freshest possible token, read straight from the Supabase client.
   *
   * `token` above is React state, so it is at most one render behind a
   * background refresh. For a REST call that does not matter: the
   * previous token is still valid until its own expiry, so a slightly
   * stale one succeeds. For a socket subscribe it matters a great deal
   * — the gateway authorizes once, at subscribe time, and then streams
   * indefinitely, so presenting an expired token there means a board
   * that connects and silently receives nothing.
   */
  getAccessToken: () => Promise<string | null>;
  /** True until the initial session read + /auth/me revalidation finishes. */
  isLoading: boolean;
  /** The Owner behind a "sign in as" session, or null in an ordinary
   * one. Drives the banner, and its presence is what makes
   * stopImpersonating() available. */
  impersonator: SafeUser | null;
  login: (email: string, password: string) => Promise<SafeUser>;
  /** Creates the account and returns what the backend will say about
   * it. Starts no session — verification is mandatory. */
  register: (input: RegisterInput) => Promise<RegistrationResult>;
  /** Adopts a session returned by the API — today, the one handed back
   * by completing a password reset. */
  adoptSession: (result: LoginResult) => Promise<SafeUser>;
  /** Adopts a token minted by the impersonate endpoint. */
  startImpersonating: (result: LoginResult) => SafeUser;
  /** Drops the borrowed session. No-op when not impersonating. */
  stopImpersonating: () => SafeUser | null;
  /** Re-reads the current user from the API — after verifying an email,
   * say, so the banner clears without a reload. */
  refreshUser: () => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function readImpersonation(): StoredImpersonation | null {
  try {
    const raw = window.localStorage.getItem(IMPERSONATION_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as StoredImpersonation) : null;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const supabase = getSupabaseClient();

  // The ordinary session: the token comes from Supabase, the user from
  // our API. Kept apart because they are refreshed by different things.
  const [supabaseToken, setSupabaseToken] = useState<string | null>(null);
  const [supabaseUser, setSupabaseUser] = useState<SafeUser | null>(null);
  const [impersonation, setImpersonation] =
    useState<StoredImpersonation | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  /**
   * The impersonation overlay.
   *
   * When it is set, it *shadows* the Supabase session rather than
   * replacing it — the Owner's own session stays live in the Supabase
   * client the whole time, quietly refreshing. That is what makes
   * "return to my account" a matter of dropping the overlay rather than
   * restoring a parked copy, and it removes the old failure mode where
   * an expired borrowed token could strand an Owner at the login screen
   * with their real session sitting unused in another localStorage key.
   */
  const effectiveToken = impersonation?.accessToken ?? supabaseToken;
  const effectiveUser = impersonation?.user ?? supabaseUser;

  // Read inside callbacks that must not be re-created when the token
  // changes — see logout and refreshUser, which would otherwise get a
  // new identity on every background refresh and re-run every effect
  // that depends on them.
  //
  // Updated in an effect rather than during render: a ref written while
  // rendering is a side effect in the render phase, which React may
  // discard or replay.
  const tokenRef = useRef<string | null>(effectiveToken);

  useEffect(() => {
    tokenRef.current = effectiveToken;
  }, [effectiveToken]);

  /**
   * Subscribes to the Supabase session for the life of the provider.
   *
   * `onAuthStateChange` fires on the initial read, on sign-in, on every
   * background token refresh, and on sign-out — so this one listener
   * keeps `token` current without anything else having to poll or
   * remember to update it. It also fires after the client picks a
   * session out of a redirect URL, which is what the confirmation and
   * password-reset pages depend on.
   */
  useEffect(() => {
    let active = true;

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!active) {
        return;
      }

      setSupabaseToken(session?.access_token ?? null);

      // Signed out at the Supabase level: drop everything, including a
      // borrowed session, which has no meaning without the Owner's.
      if (!session) {
        setSupabaseUser(null);
        window.localStorage.removeItem(IMPERSONATION_STORAGE_KEY);
        setImpersonation(null);
      }
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [supabase]);

  /**
   * The initial load: find out whether there is a session, and if so who
   * it belongs to.
   *
   * Revalidated against the API rather than trusting anything cached —
   * a deleted or deactivated staff account, or one whose sessions were
   * revoked, must lose access on the next load rather than eventually.
   */
  useEffect(() => {
    let active = true;

    async function restore() {
      const stored = readImpersonation();

      if (stored) {
        setImpersonation(stored);
      }

      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!active) {
        return;
      }

      if (!session) {
        // No Supabase session means no Owner behind a borrowed one
        // either, so a stored impersonation is orphaned.
        window.localStorage.removeItem(IMPERSONATION_STORAGE_KEY);
        setImpersonation(null);
        setIsLoading(false);
        return;
      }

      setSupabaseToken(session.access_token);

      try {
        setSupabaseUser(await authApi.me(session.access_token));
      } catch (error) {
        // Anything but a 401 is a transient failure — a flaky network,
        // a backend restart — and signing someone out over it would be
        // worse than showing a stale name for one navigation.
        if (error instanceof ApiError && error.statusCode === 401) {
          await supabase.auth.signOut();
        }
      }

      // Validate the borrowed session too, if there is one. It expires
      // in an hour and cannot be refreshed, so a stale one is the
      // expected case rather than an unusual one — and dropping it
      // silently returns the Owner to their own account, which is
      // exactly where they wanted to end up.
      if (stored && active) {
        try {
          await authApi.me(stored.accessToken);
        } catch {
          window.localStorage.removeItem(IMPERSONATION_STORAGE_KEY);
          setImpersonation(null);
        }
      }

      if (active) {
        setIsLoading(false);
      }
    }

    void restore();

    return () => {
      active = false;
    };
  }, [supabase]);

  /**
   * Hands a session from our API to the Supabase client, which then owns
   * persisting and refreshing it.
   *
   * Sign-in goes through our API rather than `signInWithPassword` here,
   * so that the per-account throttle, the audit log and the
   * EmailNotVerified error code all still apply — but what comes back
   * is a genuine Supabase session, and from this point on the client
   * keeps it alive with no further help.
   */
  const adoptSession = useCallback(
    async (result: LoginResult) => {
      if (result.refreshToken) {
        await supabase.auth.setSession({
          access_token: result.accessToken,
          refresh_token: result.refreshToken,
        });
      }

      setSupabaseToken(result.accessToken);
      setSupabaseUser(result.user);

      return result.user;
    },
    [supabase],
  );

  const login = useCallback(
    async (email: string, password: string) =>
      adoptSession(await authApi.login(email, password)),
    [adoptSession],
  );

  // Registration deliberately does *not* start a session: the new
  // account is unconfirmed and Supabase will not open one until the
  // emailed link is clicked. The caller shows a "check your inbox"
  // screen instead of navigating to the dashboard.
  const register = useCallback(
    (input: RegisterInput) => authApi.register(input),
    [],
  );

  const startImpersonating = useCallback((result: LoginResult) => {
    const stored: StoredImpersonation = {
      accessToken: result.accessToken,
      user: result.user,
    };

    window.localStorage.setItem(
      IMPERSONATION_STORAGE_KEY,
      JSON.stringify(stored),
    );
    setImpersonation(stored);

    return result.user;
  }, []);

  const stopImpersonating = useCallback(() => {
    window.localStorage.removeItem(IMPERSONATION_STORAGE_KEY);
    setImpersonation(null);

    // The Owner's own session was never touched, so returning to it is
    // just a matter of no longer shadowing it.
    return supabaseUser;
  }, [supabaseUser]);

  const refreshUser = useCallback(async () => {
    const current = tokenRef.current;

    if (!current) {
      return;
    }

    try {
      const fresh = await authApi.me(current);

      if (impersonation) {
        setImpersonation((previous) =>
          previous ? { ...previous, user: fresh } : previous,
        );
      } else {
        setSupabaseUser(fresh);
      }
    } catch {
      // A refresh is a convenience — the banner staying up for one more
      // navigation is not worth signing anybody out over. A genuinely
      // dead token is caught by the next real request either way.
    }
  }, [impersonation]);

  const getAccessToken = useCallback(async () => {
    // A borrowed session is never refreshed, so the stored token is
    // always the current one — and asking Supabase would return the
    // Owner's token instead, which is the wrong identity entirely.
    if (impersonation) {
      return impersonation.accessToken;
    }

    const {
      data: { session },
    } = await supabase.auth.getSession();

    return session?.access_token ?? null;
  }, [impersonation, supabase]);

  const logout = useCallback(() => {
    // Fire-and-forget, and local state is cleared either way.
    //
    // The server call is what actually ends the session — without it,
    // "sign out" only makes this browser forget a token that keeps
    // working elsewhere until it expires. But it must not be able to
    // *prevent* signing out: an expired token, a dropped connection or
    // an offline laptop would otherwise strand someone in a session
    // they have asked to leave. So the local clear is unconditional and
    // the revocation is best-effort.
    //
    // A borrowed "sign in as" session is refused by the API (it would
    // sign the real employee out); the banner's "return to my account"
    // is the exit for that, and the 403 here is harmless.
    const current = tokenRef.current;

    if (current) {
      void authApi.logout(current).catch(() => {
        // Nothing useful to say or do — see above.
      });
    }

    window.localStorage.removeItem(IMPERSONATION_STORAGE_KEY);
    setImpersonation(null);

    // Clears the Supabase client's own stored session and fires the
    // listener above, which nulls the rest of the state.
    void supabase.auth.signOut();
  }, [supabase]);

  const value = useMemo(
    () => ({
      user: effectiveUser,
      token: effectiveToken,
      getAccessToken,
      isLoading,
      impersonator: impersonation ? supabaseUser : null,
      login,
      register,
      adoptSession,
      startImpersonating,
      stopImpersonating,
      refreshUser,
      logout,
    }),
    [
      effectiveUser,
      effectiveToken,
      getAccessToken,
      isLoading,
      impersonation,
      supabaseUser,
      login,
      register,
      adoptSession,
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
