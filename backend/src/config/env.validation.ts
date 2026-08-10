import * as Joi from 'joi';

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

  // Throttling / rate limiting defaults
  THROTTLE_TTL_MS: Joi.number().default(60000),
  THROTTLE_LIMIT: Joi.number().default(100),

  // Staff auth (JWT). No default for the secret — a missing secret must
  // fail startup, never silently fall back to something guessable.
  JWT_SECRET: Joi.string().min(32).required().messages({
    'any.required': 'JWT_SECRET is required (use a long, random value)',
    'string.min': 'JWT_SECRET must be at least 32 characters',
  }),
  // A staff shift-length default, not a security-critical value — MVP
  // uses a single access token, no refresh token flow.
  JWT_EXPIRES_IN: Joi.string().default('12h'),

  // Customer session (QR scan). Deliberately a separate secret from
  // JWT_SECRET — staff auth and anonymous customer sessions are different
  // trust boundaries and should be rotatable independently.
  CUSTOMER_SESSION_SECRET: Joi.string().min(32).required().messages({
    'any.required':
      'CUSTOMER_SESSION_SECRET is required (use a long, random value)',
    'string.min': 'CUSTOMER_SESSION_SECRET must be at least 32 characters',
  }),
  // Seconds, not a duration string — used directly as both the JWT
  // `expiresIn` and the cookie `maxAge` (ms = this * 1000). Default 4h:
  // "a reasonable expiry ... covering a typical dining session".
  CUSTOMER_SESSION_TTL_SECONDS: Joi.number().default(14400),
});
