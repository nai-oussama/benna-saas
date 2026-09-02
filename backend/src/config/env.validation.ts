import * as Joi from 'joi';

/**
 * Environments where a secret has to be a real one. Development and test
 * deliberately keep the loose rules, so a fresh checkout boots from
 * .env.example without ceremony and CI needs no key management.
 */
const DEPLOYED_ENVS = ['staging', 'production'];

/**
 * Substrings that mark a value as a template placeholder rather than a
 * secret. `.env.example` ships `change-me-to-a-long-random-value-…`,
 * which is 45 characters long and therefore sails past a bare `min(32)`
 * — the check that length alone cannot make is "is this value *secret*",
 * and a string published in the repository is not.
 */
const PLACEHOLDER_MARKERS = [
  'change-me',
  'changeme',
  'your-secret',
  'replace-me',
  'secret',
  'password',
  'example',
];

/**
 * Rejects a secret that is a published placeholder or too repetitive to
 * carry real entropy.
 *
 * The distinct-character floor is a smoke test, not an entropy estimate:
 * 32 bytes from a CSPRNG land near 30+ distinct characters in base64,
 * while "aaaa…" or "abcabcabc…" — the shapes a human types when told a
 * value must be 32 characters — sit far below it. It is there to catch
 * carelessness, and nothing stronger should be inferred from passing it.
 */
function strongSecret(label: string): Joi.CustomValidator<string> {
  return (value: string, helpers: Joi.CustomHelpers) => {
    const lowered = value.toLowerCase();

    if (PLACEHOLDER_MARKERS.some((marker) => lowered.includes(marker))) {
      return helpers.message({
        custom:
          `${label} is still a template placeholder. Generate a real one, ` +
          'e.g. `openssl rand -base64 48`.',
      });
    }

    if (new Set(value).size < 16) {
      return helpers.message({
        custom:
          `${label} has too few distinct characters to be random. ` +
          'Generate one with `openssl rand -base64 48`.',
      });
    }

    return value;
  };
}

/**
 * Validates process.env at application bootstrap.
 *
 * Production-readiness rationale: a misconfigured environment variable
 * (missing DATABASE_URL, malformed PORT, etc.) should crash the app
 * immediately on startup with a clear error — not fail mysteriously on
 * the first request that happens to touch the missing config.
 */
export const envValidationSchema = Joi.object({
  NODE_ENV: Joi.string()
    .valid('development', 'test', 'staging', 'production')
    .default('development'),

  PORT: Joi.number().port().default(3000),

  API_PREFIX: Joi.string().default('api'),

  // Database
  DATABASE_URL: Joi.string().uri().required().messages({
    'any.required':
      'DATABASE_URL is required (e.g. postgresql://user:pass@host:5432/dbname)',
  }),

  // CORS. Deliberately no "*" default — see configuration.ts.
  CORS_ORIGIN: Joi.string().default('http://localhost:3001'),

  // How many proxies sit in front of this app, or which to trust. Off by
  // default because the safe value depends on the deployment and only
  // the operator knows it — see parseTrustProxy in configuration.ts for
  // what each shape means and why "1" beats "true".
  //
  // Every per-IP rate limit in this app depends on it being right: left
  // off behind a load balancer, `req.ip` is the balancer for every
  // caller and the limits stop distinguishing anybody.
  TRUST_PROXY: Joi.string().default('false'),

  // Throttling / rate limiting defaults
  THROTTLE_TTL_MS: Joi.number().default(60000),
  THROTTLE_LIMIT: Joi.number().default(100),

  // Staff auth (JWT). No default for the secret — a missing secret must
  // fail startup, never silently fall back to something guessable.
  //
  // Length is necessary but nowhere near sufficient: this key forges
  // any staff session in any restaurant, so in a deployed environment
  // it must also not be the placeholder that ships in .env.example. A
  // deployment made by copying that file and filling in DATABASE_URL is
  // the single most likely way this app would ever run on a signing key
  // that is public knowledge, and until now it booted cleanly.
  JWT_SECRET: Joi.string()
    .min(32)
    .required()
    .when('NODE_ENV', {
      is: Joi.valid(...DEPLOYED_ENVS),
      then: Joi.string().custom(strongSecret('JWT_SECRET')),
    })
    .messages({
      'any.required': 'JWT_SECRET is required (use a long, random value)',
      'string.min': 'JWT_SECRET must be at least 32 characters',
    }),
  // A staff shift-length default, not a security-critical value — MVP
  // uses a single access token, no refresh token flow.
  JWT_EXPIRES_IN: Joi.string().default('12h'),

  // ---- Supabase Auth ----
  // Where staff identities live. The URL is the project origin copied
  // straight from the dashboard; the issuer and JWKS URL are derived
  // from it (see configuration.ts) so they cannot disagree.
  SUPABASE_URL: Joi.string().uri().required().messages({
    'any.required':
      'SUPABASE_URL is required (e.g. https://<project-ref>.supabase.co)',
  }),

  // Bypasses every Supabase policy. Used only for writes this API has
  // already authorized itself — creating an employee account, setting a
  // password, revoking sessions. Never sent to a browser.
  SUPABASE_SERVICE_ROLE_KEY: Joi.string().min(20).required().messages({
    'any.required':
      'SUPABASE_SERVICE_ROLE_KEY is required (Dashboard > Project Settings > API)',
  }),

  // The public key, used for the calls a user is entitled to make on
  // their own behalf (sign in, request a reset link). Required rather
  // than optional: falling back to the service role for those would
  // silently disable the rate limits that make them safe to expose.
  SUPABASE_ANON_KEY: Joi.string().min(20).required().messages({
    'any.required':
      'SUPABASE_ANON_KEY is required (Dashboard > Project Settings > API)',
  }),

  // Only for self-hosted Supabase, whose host layout differs. Hosted
  // projects derive this from SUPABASE_URL and should leave it unset.
  SUPABASE_JWKS_URL: Joi.string().uri().optional(),

  // "Sign in as" tokens. Supabase has no impersonation primitive, so
  // this is the one staff token we still sign ourselves — and it gets
  // its own key for the same reason CUSTOMER_SESSION_SECRET does:
  // borrowed authority and ordinary authority are different trust
  // boundaries, and a key that signs both cannot be rotated for one
  // without ending every session of the other.
  IMPERSONATION_TOKEN_SECRET: Joi.string()
    .min(32)
    .required()
    .invalid(Joi.ref('JWT_SECRET'), Joi.ref('CUSTOMER_SESSION_SECRET'))
    .when('NODE_ENV', {
      is: Joi.valid(...DEPLOYED_ENVS),
      then: Joi.string().custom(strongSecret('IMPERSONATION_TOKEN_SECRET')),
    })
    .messages({
      'any.required':
        'IMPERSONATION_TOKEN_SECRET is required (use a long, random value)',
      'string.min': 'IMPERSONATION_TOKEN_SECRET must be at least 32 characters',
      'any.invalid':
        'IMPERSONATION_TOKEN_SECRET must differ from JWT_SECRET and ' +
        'CUSTOMER_SESSION_SECRET — each is a separate trust boundary.',
    }),
  // An Owner opens one of these to check what a role can see, not to
  // work a service in it. Unrefreshable by construction (no Supabase
  // refresh token exists for it), so this is a hard ceiling.
  IMPERSONATION_EXPIRES_IN: Joi.string().default('1h'),

  // Customer session (QR scan). Deliberately a separate secret from
  // JWT_SECRET — staff auth and anonymous customer sessions are different
  // trust boundaries and should be rotatable independently.
  //
  // `invalid(Joi.ref('JWT_SECRET'))` is the part that enforces the
  // "different secret" the comment above has always asserted. Reusing
  // one key across both would collapse two trust boundaries into one:
  // a staff token would verify as a customer session, and its payload
  // carries no `sessionId` — which Prisma reads as "no filter at all",
  // turning "my cart" and "my orders" into everyone's. Cheap to state
  // here, and impossible to get wrong afterwards.
  CUSTOMER_SESSION_SECRET: Joi.string()
    .min(32)
    .required()
    .invalid(Joi.ref('JWT_SECRET'))
    .when('NODE_ENV', {
      is: Joi.valid(...DEPLOYED_ENVS),
      then: Joi.string().custom(strongSecret('CUSTOMER_SESSION_SECRET')),
    })
    .messages({
      'any.required':
        'CUSTOMER_SESSION_SECRET is required (use a long, random value)',
      'string.min': 'CUSTOMER_SESSION_SECRET must be at least 32 characters',
      'any.invalid':
        'CUSTOMER_SESSION_SECRET must differ from JWT_SECRET — staff auth ' +
        'and customer sessions are separate trust boundaries.',
    }),
  // Seconds, not a duration string — used directly as both the JWT
  // `expiresIn` and the cookie `maxAge` (ms = this * 1000). Default 4h:
  // "a reasonable expiry ... covering a typical dining session".
  CUSTOMER_SESSION_TTL_SECONDS: Joi.number().default(14400),

  // Transactional email (Resend): the verification link sent on sign-up
  // and the password-reset link. Deliberately all optional — an install
  // with no key still boots and still runs both flows, with MailService
  // logging each message and its link instead of sending it. That keeps
  // local dev free of an email account, and means a revoked key degrades
  // to "links have to be read out of the server log", not a dead API.
  RESEND_API_KEY: Joi.string().optional(),
  // Must be a domain verified in Resend before real delivery works;
  // resend.dev's shared sender only reaches the account's own address.
  MAIL_FROM: Joi.string().default('Benna <onboarding@resend.dev>'),
  // The frontend's public origin — emailed links are pages a person
  // opens, not API routes. Same value as CORS_ORIGIN in a normal
  // deployment, kept separate because CORS_ORIGIN may list several.
  APP_URL: Joi.string().uri().default('http://localhost:3001'),

  // Image uploads (logos, cover photos, menu-item pictures). The
  // directory is created on first write, so a fresh checkout needs no
  // setup step. 5 MB is comfortably above a photo straight off a phone
  // once it's been through any resizing, and well below anything that
  // would strain an in-memory upload.
  UPLOAD_DIR: Joi.string().default('./uploads'),
  UPLOAD_MAX_BYTES: Joi.number().default(5242880),
  // Where uploaded images are publicly reachable.
  //
  // Optional in dev, where a URL is echoed back on whichever host the
  // client used so that a laptop on localhost and a phone on the LAN
  // both work. Required once deployed, because that fallback reads the
  // request's `Host` header — a value the client chooses. An upload made
  // with `Host: evil.example` comes back as
  // `http://evil.example/uploads/<uuid>.png`, and the dashboard stores
  // that string in MenuItem.imageUrl or Restaurant.logoUrl, where it is
  // then served to every customer who opens the menu. Pinning the origin
  // is what stops a header deciding where a restaurant's own images load
  // from. See UploadsService.resolveBaseUrl for the matching backstop.
  PUBLIC_BASE_URL: Joi.string()
    .uri()
    .when('NODE_ENV', {
      is: Joi.valid(...DEPLOYED_ENVS),
      then: Joi.required().messages({
        'any.required':
          'PUBLIC_BASE_URL is required outside development — upload URLs must ' +
          'not be derived from the client-supplied Host header.',
      }),
      otherwise: Joi.optional(),
    }),

  // ---- Billing (the PRO plan) ----
  // Defaults are the plan as sold: one 15-day trial, then 5,000 DZD a
  // month. They are environment variables and not constants because the
  // price is a business decision that must be changeable without a code
  // change — but note that changing it only affects payments submitted
  // afterwards; an already-submitted payment keeps the amount it was
  // created with.
  BILLING_TRIAL_DAYS: Joi.number().integer().min(1).max(365).default(15),
  BILLING_MONTHLY_PRICE: Joi.number().integer().min(0).default(5000),
  BILLING_CURRENCY: Joi.string().length(3).uppercase().default('DZD'),
  BILLING_PERIOD_MONTHS: Joi.number().integer().min(1).max(24).default(1),

  // The official EDahabia destination, shown to Owners on the
  // subscription page. There is no Edahabia/SATIM API here by design —
  // the flow is "transfer, then upload the receipt for a human to
  // check" — so these strings are the whole payment integration and
  // must be set correctly in production.
  EDAHABIA_ACCOUNT_NAME: Joi.string().default('Benna SaaS'),
  EDAHABIA_ACCOUNT_NUMBER: Joi.string().default('0000 0000 0000 0000'),
  EDAHABIA_INSTRUCTIONS: Joi.string().allow('').optional(),
  BILLING_SUPPORT_CONTACT: Joi.string().allow('').optional(),

  // Receipts. A separate directory from UPLOAD_DIR on purpose — that one
  // is served publicly as static files, and a payment receipt must never
  // be (see configuration.ts).
  PAYMENT_PROOF_DIR: Joi.string().default('./private-uploads/payment-proofs'),
  PAYMENT_PROOF_MAX_BYTES: Joi.number().default(5242880),
});
