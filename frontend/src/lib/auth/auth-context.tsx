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
import { authApi } from "@/lib/api/auth";
import type { SafeUser } from "@/lib/api/types";

const STORAGE_KEY = "restaurant_saas.staff_auth";

interface StoredAuth {
  accessToken: string;
  user: SafeUser;
}

interface AuthContextValue {
  user: SafeUser | null;
  token: string | null;
  /** True until the initial localStorage read + /auth/me revalidation finishes. */
  isLoading: boolean;
  login: (email: string, password: string) => Promise<SafeUser>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function readStoredAuth(): StoredAuth | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as StoredAuth) : null;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<SafeUser | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const stored = readStoredAuth();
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
    setToken(stored.accessToken);
    setUser(stored.user);

    authApi
      .me(stored.accessToken)
      .then((freshUser) => {
        setUser(freshUser);
      })
      .catch((error) => {
        if (error instanceof ApiError && error.statusCode === 401) {
          window.localStorage.removeItem(STORAGE_KEY);
          setUser(null);
          setToken(null);
        }
      })
      .finally(() => setIsLoading(false));
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const result = await authApi.login(email, password);
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ accessToken: result.accessToken, user: result.user }),
    );
    setToken(result.accessToken);
    setUser(result.user);
    return result.user;
  }, []);

  const logout = useCallback(() => {
    window.localStorage.removeItem(STORAGE_KEY);
    setToken(null);
    setUser(null);
  }, []);

  const value = useMemo(
    () => ({ user, token, isLoading, login, logout }),
    [user, token, isLoading, login, logout],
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
