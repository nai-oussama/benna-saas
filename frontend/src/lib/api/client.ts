const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3000/api/v1";

const HttpStatus = {
  NoContent: 204,
} as const;

/**
 * Every error response from the backend is normalized by
 * AllExceptionsFilter into { statusCode, message, error, path, timestamp }
 * (message may be a single string or an array of validation messages).
 */
interface ApiErrorBody {
  statusCode: number;
  message: string | string[];
  error: string;
}

export class ApiError extends Error {
  readonly statusCode: number;
  readonly errorCode: string;

  constructor(statusCode: number, message: string, errorCode: string) {
    super(message);
    this.name = "ApiError";
    this.statusCode = statusCode;
    this.errorCode = errorCode;
  }
}

interface RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  body?: unknown;
  /** Staff bearer token. Customer endpoints rely on the HttpOnly session
   * cookie instead (sent automatically via credentials: "include"). */
  token?: string | null;
  signal?: AbortSignal;
}

/**
 * Builds the request URL and refuses to leave the API it was pointed at.
 *
 * Paths are assembled by template literals all over `lib/api`, and the
 * values interpolated into them are route parameters — an id straight
 * out of the URL bar. `..` segments in one of those escape the prefix
 * entirely: an id of `../../../admin/payments` against a base of
 * `http://host/api/v1` resolves to `http://host/api/admin/payments`,
 * a different endpoint from the one the call site named.
 *
 * That matters more on the server than in a browser. Several pages are
 * React Server Components — `restaurants/[id]` fetches during
 * `generateMetadata` — so this runs on the Next.js server, which may sit
 * inside a network the caller cannot otherwise reach. A caller who can
 * steer that request steers a machine with privileged network position,
 * which is the confused deputy SSRF is named for. In the browser the
 * same trick only lets someone aim their own session at their own API.
 *
 * Checked here rather than at fifty call sites because this is the one
 * place a URL is actually assembled, and a check every future call site
 * inherits is worth more than fifty that each have to remember.
 *
 * Host takeover is already impossible — the base is a complete origin
 * concatenated as a prefix, not a `new URL(path, base)` resolution that
 * `//evil.example` could hijack — but the origin is asserted anyway so
 * that stays true if the join is ever rewritten.
 */
function resolveApiUrl(path: string): string {
  // Only the path is inspected for traversal. A query value is free to
  // contain dots — `?search=a..b` is an ordinary menu search — and it
  // cannot move the request anywhere.
  const [rawPath] = path.split(/[?#]/);

  // Rejected on the raw segments rather than inferred from the resolved
  // pathname, because a prefix check alone is not enough: against a base
  // of `/api/v1`, `../../admin/payments` resolves to `/api/v1/admin/
  // payments`, which still starts with the prefix while naming a
  // completely different endpoint than the call site asked for. No path
  // built in `lib/api` ever legitimately contains a dot segment.
  const hasDotSegment = rawPath.split("/").some((segment) => {
    let decoded = segment;
    try {
      decoded = decodeURIComponent(segment);
    } catch {
      // A malformed escape is not a dot segment; the URL parse below
      // decides whether it is usable at all.
    }
    return decoded === "." || decoded === "..";
  });

  const base = new URL(API_BASE_URL);
  const resolved = new URL(`${API_BASE_URL}${path}`);

  const basePath = base.pathname.endsWith("/")
    ? base.pathname
    : `${base.pathname}/`;

  if (
    hasDotSegment ||
    resolved.origin !== base.origin ||
    !`${resolved.pathname}/`.startsWith(basePath)
  ) {
    throw new ApiError(400, "Invalid request path", "InvalidRequestPath");
  }

  return resolved.toString();
}

/**
 * Every successful response is wrapped by TransformInterceptor as
 * { success: true, data, timestamp } — this unwraps it so callers just
 * get the `data` payload, typed as T.
 */
async function apiRequest<T>(
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  const headers: Record<string, string> = {};
  let body: BodyInit | undefined;

  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(options.body);
  }
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }

  const response = await fetch(resolveApiUrl(path), {
    method: options.method ?? "GET",
    headers,
    body,
    // Required for the customer session HttpOnly cookie to be sent/set
    // across the frontend/backend origin split.
    credentials: "include",
    signal: options.signal,
  });

  if (response.status === HttpStatus.NoContent) {
    return undefined as T;
  }

  const json = (await response.json().catch(() => null)) as unknown;

  if (!response.ok) {
    const errorBody = json as ApiErrorBody | null;
    const rawMessage = errorBody?.message ?? response.statusText;
    const message = Array.isArray(rawMessage)
      ? rawMessage.join(", ")
      : rawMessage;
    throw new ApiError(
      response.status,
      message || "Something went wrong",
      errorBody?.error ?? "UnknownError",
    );
  }

  // Checked via `in`, not `envelope?.data ?? json` — a `??` fallback
  // would misfire if `data` were itself a legitimate `null`/`false`/`0`,
  // silently returning the whole envelope instead of that real value.
  if (json !== null && typeof json === "object" && "data" in json) {
    return (json as { data: T }).data;
  }
  return json as T;
}

/**
 * True when the restaurant's subscription has lapsed and the API refused
 * to act (HTTP 402, `SubscriptionRequired`).
 *
 * Worth its own predicate because it is the one failure with a specific,
 * useful response: send the Owner to /staff/subscription. Everything
 * else the API refuses is either a bug or a permission the user cannot
 * change, and gets a toast.
 */
export function isSubscriptionRequired(error: unknown): boolean {
  return error instanceof ApiError && error.statusCode === 402;
}

/** True when `error` is the customer session cookie being missing/expired
 * (CustomerSessionGuard's 401) — the one ApiError case customer-facing
 * pages render a distinct "please rescan the QR code" state for. */
export function isSessionExpired(error: unknown): boolean {
  return error instanceof ApiError && error.statusCode === 401;
}

export const api = {
  get: <T>(path: string, token?: string | null, signal?: AbortSignal) =>
    apiRequest<T>(path, { token, signal }),
  post: <T>(
    path: string,
    body?: unknown,
    token?: string | null,
    signal?: AbortSignal,
  ) => apiRequest<T>(path, { method: "POST", body, token, signal }),
  patch: <T>(
    path: string,
    body?: unknown,
    token?: string | null,
    signal?: AbortSignal,
  ) => apiRequest<T>(path, { method: "PATCH", body, token, signal }),
  delete: <T>(path: string, token?: string | null, signal?: AbortSignal) =>
    apiRequest<T>(path, { method: "DELETE", token, signal }),
};
