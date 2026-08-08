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
    origin: string;
  };
  throttle: {
    ttlMs: number;
    limit: number;
  };
  jwt: {
    secret: string;
    expiresIn: string;
  };
  customerSession: {
    secret: string;
    ttlSeconds: number;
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
    origin: process.env.CORS_ORIGIN ?? '*',
  },
  throttle: {
    ttlMs: parseInt(process.env.THROTTLE_TTL_MS ?? '60000', 10),
    limit: parseInt(process.env.THROTTLE_LIMIT ?? '100', 10),
  },
  jwt: {
    secret: process.env.JWT_SECRET ?? '',
    expiresIn: process.env.JWT_EXPIRES_IN ?? '12h',
  },
  customerSession: {
    secret: process.env.CUSTOMER_SESSION_SECRET ?? '',
    ttlSeconds: parseInt(
      process.env.CUSTOMER_SESSION_TTL_SECONDS ?? '14400',
      10,
    ),
  },
});
