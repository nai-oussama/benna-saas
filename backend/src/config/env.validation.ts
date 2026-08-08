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

  // CORS
  CORS_ORIGIN: Joi.string().default('*'),

  // Throttling / rate limiting defaults
  THROTTLE_TTL_MS: Joi.number().default(60000),
  THROTTLE_LIMIT: Joi.number().default(100),
});
