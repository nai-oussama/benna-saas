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

  const response = await fetch(`${API_BASE_URL}${path}`, {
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
