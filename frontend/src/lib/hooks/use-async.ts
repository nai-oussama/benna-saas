"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "@/lib/api/client";

interface UseAsyncResult<T> {
  data: T | null;
  error: string | null;
  /** The failed request's HTTP status, when the error was an ApiError —
   * lets callers branch on specific statuses (e.g. 401 -> "please
   * rescan the QR code") without the hook baking in that UI decision. */
  errorStatusCode: number | null;
  isLoading: boolean;
  refetch: () => void;
}

/**
 * Shared load/error/refetch plumbing for the many staff pages that just
 * fetch one resource on mount and offer a manual refresh button.
 *
 * `fn` must be a stable reference — wrap the fetcher in `useCallback` at
 * the call site with its own literal dependency array (e.g.
 * `useCallback(() => api.get(id, token), [id, token])`). That keeps this
 * hook's own dependency arrays literal too, which the stricter
 * React Compiler-era hooks lint requires — a single generic `deps: []`
 * parameter forwarded into useCallback/useEffect can't be statically
 * verified and is rejected.
 */
export function useAsync<T>(fn: () => Promise<T>): UseAsyncResult<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errorStatusCode, setErrorStatusCode] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  // Ignores results from a stale in-flight request (e.g. fn changed
  // before the previous call resolved) so a slow response can't clobber
  // fresher data. Mutated only inside the load() callback, never during
  // render.
  const requestId = useRef(0);

  const load = useCallback(() => {
    const id = ++requestId.current;
    setIsLoading(true);
    setError(null);
    setErrorStatusCode(null);

    fn()
      .then((result) => {
        if (id === requestId.current) {
          setData(result);
        }
      })
      .catch((err: unknown) => {
        if (id === requestId.current) {
          setError(
            err instanceof ApiError
              ? err.message
              : "Something went wrong. Please try again.",
          );
          setErrorStatusCode(err instanceof ApiError ? err.statusCode : null);
        }
      })
      .finally(() => {
        if (id === requestId.current) {
          setIsLoading(false);
        }
      });
  }, [fn]);

  useEffect(() => {
    // The canonical "fetch on mount / when deps change" effect (see
    // "You Might Not Need an Effect" in the React docs — data fetching
    // is one of the cases they call out as a genuine effect). load()'s
    // first statement is setIsLoading(true), which is what the lint
    // rule is reacting to; the race-condition guard is requestId above.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  return { data, error, errorStatusCode, isLoading, refetch: load };
}
