import { existsSync } from 'node:fs';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  REDIS_URL: z.url({ protocol: /^rediss?$/ }),
  /** How long a dashboard login stays valid. */
  SESSION_TTL_SECONDS: z.coerce.number().int().min(60).default(86_400),
  /**
   * Number of reverse proxies in front of the API. Must be exact: it decides which
   * address rate limiting sees as the client. 0 means clients connect directly.
   */
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).default(0),
});

export type AppConfig = z.infer<typeof envSchema>;

/**
 * Validates the environment once at startup. A missing or malformed variable
 * stops the process immediately instead of failing on the first request that needs it.
 */
export function parseEnv(env: Record<string, string | undefined>): AppConfig {
  const result = envSchema.safeParse(env);
  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `  ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${problems}`);
  }
  return result.data;
}

/** Reads `.env` when present (local development), then validates `process.env`. */
export function loadConfig(): AppConfig {
  if (existsSync('.env')) {
    process.loadEnvFile('.env');
  }
  return parseEnv(process.env);
}
