/**
 * Central, typed application configuration.
 *
 * Rationale: every other module reads config via ConfigService.get<T>(...)
 * against this shape, instead of reaching into process.env directly.
 * Keeps environment variable names in exactly one place and gives us
 * autocomplete + type safety everywhere else.
 */
export interface AppConfig {
  env: string;
  port: number;
  apiPrefix: string;
  database: {
    url: string;
  };
  cors: {
    origin: string | string[];
  };
  /**
   * What Express should believe about `X-Forwarded-For` — the value
   * handed to `app.set('trust proxy', …)`. `false` (the default) means
   * "there is no proxy in front of me, take the socket address".
   *
   * This is a security setting in both directions, which is why it has
   * no clever default. Leave it off behind a reverse proxy and every
   * request appears to come from the proxy, collapsing all of the
   * per-IP rate limits into a single bucket shared by the whole
   * internet. Turn it on when there is *no* proxy and any client can
   * forge the header, which hands them a fresh rate-limit budget per
   * request. Only the operator knows which is true.
   */
  trustProxy: boolean | number | string;
  throttle: {
    ttlMs: number;
    limit: number;
  };
  jwt: {
    secret: string;
    expiresIn: string;
  };
  /**
   * Supabase Auth — where staff identities and passwords actually live.
   *
   * Two keys, deliberately not one. `serviceRoleKey` bypasses every
   * policy Supabase has and is used only for administrative writes we
   * have already authorized ourselves (creating an employee's account,
   * setting a password, revoking sessions). `anonKey` is what the
   * ordinary user-facing calls go out with — signing in, asking for a
   * reset link — because those are operations a caller is *supposed* to
   * be able to make on their own behalf, and running them with the
   * service role would silently lift the rate limits and protections
   * that exist to make them safe.
   */
  supabase: {
    /** Project origin, e.g. `https://<ref>.supabase.co`, no trailing slash. */
    url: string;
    serviceRoleKey: string;
    anonKey: string;
    /**
     * Where the public signing keys are published. Verification is
     * local: the key set is fetched once, cached, and every request
     * after that is checked without touching the Auth server.
     *
     * Note the path — `/auth/v1/.well-known/jwks.json` is served
     * unauthenticated, whereas `/auth/v1/jwks` demands an `apikey`
     * header and 401s without one. Overridable for self-hosted setups.
     */
    jwksUrl: string;
    /** Expected `iss` on a Supabase access token. */
    issuer: string;
    /** Expected `aud`. Supabase stamps every signed-in user with this. */
    audience: string;
  };
  /**
   * "Sign in as" tokens — the one thing Supabase has no primitive for,
   * so we still mint it ourselves (see ImpersonationTokenService).
   * Separate secret from JWT_SECRET and CUSTOMER_SESSION_SECRET for the
   * same reason those two are separate from each other: three different
   * trust boundaries, independently rotatable.
   */
  impersonation: {
    secret: string;
    expiresIn: string;
  };
  customerSession: {
    secret: string;
    ttlSeconds: number;
  };
  mail: {
    /** Resend API key. Undefined is a supported state, not a
     * misconfiguration: without it MailService logs each message (link
     * included) instead of sending, which is what makes the verification
     * and password-reset flows testable in local dev with no account. */
    resendApiKey: string | undefined;
    /** RFC 5322 From header, e.g. `Benna <no-reply@example.com>`. The
     * domain must be one verified in the Resend dashboard. */
    from: string;
    /** Public base URL of the *frontend*, not this API — every link in
     * an email points at a page the user opens in a browser. */
    appUrl: string;
  };
  uploads: {
    /** Where uploaded images are written, and served back from. */
    directory: string;
    maxBytes: number;
    /** Pins the origin in returned image URLs. Left undefined in dev, so
     * an upload is echoed back on whichever host the client used (Mac
     * localhost or LAN IP); set it in production, where the reverse
     * proxy's public host is the only correct answer. */
    publicBaseUrl: string | undefined;
  };
  /**
   * The PRO plan and how a restaurant pays for it. Every value a client
   * might otherwise try to send us — price, currency, billed period —
   * lives here and is read server-side at submission time, so a payment's
   * amount is a fact about our price list rather than about the request
   * body (see PaymentsService.submit).
   */
  billing: {
    /** Trial length in whole days. 15 per the plan. */
    trialDays: number;
    /** Price of one month of PRO, in `currency` units (not centimes). */
    monthlyPrice: number;
    /** ISO 4217 — DZD. The billing currency is the platform's, and has
     * nothing to do with the currency a restaurant prices its menu in. */
    currency: string;
    /** Months bought by one payment. One month, per the plan. */
    periodMonths: number;
    /**
     * The official EDahabia payment instructions, shown verbatim to an
     * Owner on the subscription page. Configured by whoever operates the
     * platform, never hardcoded, and deliberately *not* per-restaurant:
     * there is one account money goes to.
     */
    edahabia: {
      accountName: string;
      accountNumber: string;
      /** Free text under the account details — bank, branch, whatever the
       * operator needs the payer to know. Optional. */
      instructions: string | undefined;
      /** Where an Owner should turn if a payment goes wrong. Optional. */
      supportContact: string | undefined;
    };
    /**
     * Where payment receipts are written. Deliberately a *different*
     * directory from `uploads.directory`, which main.ts serves to the
     * whole internet as static files — a receipt naming a card and an
     * amount must never be one guessed URL away from public. Nothing
     * serves this directory; the only way back out is the authorized
     * endpoint (see PaymentProofsService).
     */
    proofDirectory: string;
    proofMaxBytes: number;
  };
}

// CORS_ORIGIN is comma-separated (see .env.example) so local dev can
// allow both "http://localhost:3001" (Mac browser) and a LAN IP
// (phone on the same Wi-Fi) at once. A single origin passes through
// unchanged. Deliberately no "*" fallback: main.ts always sets
// credentials:true (required for the signed customer session cookie),
// and browsers reject a wildcard origin combined with credentials — so
// an operator who forgets to set CORS_ORIGIN in production would get a
// silently broken API rather than an accidentally wide-open one.
export function parseCorsOrigin(raw: string): string | string[] {
  const origins = raw
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  return origins.length > 1 ? origins : raw;
}

/**
 * Accepts the three shapes Express understands, and nothing else:
 *   - "false" / unset — no proxy (the default).
 *   - a hop count ("1") — trust that many proxies nearest to us. This is
 *     the right answer for a single load balancer, and is safer than
 *     `true`, which trusts the entire forwarded chain including hops a
 *     client wrote themselves.
 *   - an IP or comma-separated list/CIDR — trust exactly these.
 *
 * "true" is deliberately *not* special-cased into a boolean. Express
 * accepts it, but it means "trust every hop", which lets any client
 * prepend an address and choose their own rate-limit bucket.
 */
function parseTrustProxy(raw: string | undefined): boolean | number | string {
  const value = raw?.trim();

  if (!value || value === 'false') {
    return false;
  }

  return /^\d+$/.test(value) ? parseInt(value, 10) : value;
}

/**
 * Derives everything Supabase-shaped from the one value an operator
 * actually copies out of the dashboard.
 *
 * The issuer and JWKS URL are *derived* rather than configured because
 * they are not independent facts — they are consequences of the project
 * URL, and letting them be set separately would allow a deployment
 * where tokens are verified against one project's keys while
 * administrative writes go to another. The JWKS URL stays overridable
 * for self-hosted Supabase, which does not follow the same host layout.
 */
function supabaseConfig(): AppConfig['supabase'] {
  // Trailing slashes are the classic copy-paste artefact, and they would
  // otherwise produce `https://ref.supabase.co//auth/v1` — an issuer that
  // never matches the `iss` claim, failing every token with a message
  // that points nowhere near the real cause.
  const url = (process.env.SUPABASE_URL ?? '').replace(/\/+$/, '');

  return {
    url,
    serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY ?? '',
    anonKey: process.env.SUPABASE_ANON_KEY ?? '',
    jwksUrl:
      process.env.SUPABASE_JWKS_URL || `${url}/auth/v1/.well-known/jwks.json`,
    issuer: `${url}/auth/v1`,
    audience: 'authenticated',
  };
}

export default (): AppConfig => ({
  env: process.env.NODE_ENV ?? 'development',
  port: parseInt(process.env.PORT ?? '3000', 10),
  apiPrefix: process.env.API_PREFIX ?? 'api',
  database: {
    url: process.env.DATABASE_URL ?? '',
  },
  cors: {
    origin: parseCorsOrigin(process.env.CORS_ORIGIN ?? 'http://localhost:3001'),
  },
  trustProxy: parseTrustProxy(process.env.TRUST_PROXY),
  throttle: {
    ttlMs: parseInt(process.env.THROTTLE_TTL_MS ?? '60000', 10),
    limit: parseInt(process.env.THROTTLE_LIMIT ?? '100', 10),
  },
  jwt: {
    secret: process.env.JWT_SECRET ?? '',
    expiresIn: process.env.JWT_EXPIRES_IN ?? '12h',
  },
  supabase: supabaseConfig(),
  impersonation: {
    secret: process.env.IMPERSONATION_TOKEN_SECRET ?? '',
    expiresIn: process.env.IMPERSONATION_EXPIRES_IN ?? '1h',
  },
  customerSession: {
    secret: process.env.CUSTOMER_SESSION_SECRET ?? '',
    ttlSeconds: parseInt(
      process.env.CUSTOMER_SESSION_TTL_SECONDS ?? '14400',
      10,
    ),
  },
  mail: {
    // Empty string treated as absent, so commenting the value out and
    // blanking it behave the same way.
    resendApiKey: process.env.RESEND_API_KEY || undefined,
    from: process.env.MAIL_FROM ?? 'Benna <onboarding@resend.dev>',
    appUrl: process.env.APP_URL ?? 'http://localhost:3001',
  },
  uploads: {
    directory: process.env.UPLOAD_DIR ?? './uploads',
    maxBytes: parseInt(process.env.UPLOAD_MAX_BYTES ?? '5242880', 10),
    publicBaseUrl: process.env.PUBLIC_BASE_URL || undefined,
  },
  billing: {
    trialDays: parseInt(process.env.BILLING_TRIAL_DAYS ?? '15', 10),
    monthlyPrice: parseInt(process.env.BILLING_MONTHLY_PRICE ?? '5000', 10),
    currency: process.env.BILLING_CURRENCY ?? 'DZD',
    periodMonths: parseInt(process.env.BILLING_PERIOD_MONTHS ?? '1', 10),
    edahabia: {
      accountName: process.env.EDAHABIA_ACCOUNT_NAME ?? 'Benna SaaS',
      accountNumber:
        process.env.EDAHABIA_ACCOUNT_NUMBER ?? '0000 0000 0000 0000',
      instructions: process.env.EDAHABIA_INSTRUCTIONS || undefined,
      supportContact: process.env.BILLING_SUPPORT_CONTACT || undefined,
    },
    proofDirectory:
      process.env.PAYMENT_PROOF_DIR ?? './private-uploads/payment-proofs',
    proofMaxBytes: parseInt(
      process.env.PAYMENT_PROOF_MAX_BYTES ?? '5242880',
      10,
    ),
  },
});
