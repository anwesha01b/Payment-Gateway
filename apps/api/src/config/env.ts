import { existsSync } from 'node:fs';
import { z } from 'zod';

/** The key in `.env.example`. Public, so it must never protect real data. */
export const DEVELOPMENT_ENCRYPTION_KEY = 'ZGV2ZWxvcG1lbnQtb25seS1rZXktZG8tbm90LXVzZSE=';

const ENCRYPTION_KEY_BYTES = 32;

const booleanFlag = z
  .enum(['true', 'false'], 'must be "true" or "false"')
  .transform((value) => value === 'true');

const envSchema = z
  .object({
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
    /**
     * Whether this process runs the background jobs (webhook delivery, order expiry).
     * Turn off on instances that should only serve API requests.
     */
    WORKERS_ENABLED: booleanFlag.default(true),
    /** How often the background jobs look for work. */
    WORKER_POLL_INTERVAL_MS: z.coerce.number().int().min(100).default(1000),
    /**
     * Whether webhooks may be sent to private network addresses such as localhost.
     * Needed for local development; a security hole anywhere else, because it lets
     * a merchant make this server call internal services. Off by default in production.
     */
    WEBHOOK_ALLOW_PRIVATE_ADDRESSES: booleanFlag.optional(),
    /** Encrypts bank account numbers and webhook secrets at rest (AES-256-GCM). */
    DATA_ENCRYPTION_KEY: z
      .string()
      .refine(
        (value) => Buffer.from(value, 'base64').length === ENCRYPTION_KEY_BYTES,
        'must be 32 random bytes, base64-encoded (generate with: openssl rand -base64 32)',
      ),
  })
  .refine(
    (env) =>
      env.NODE_ENV !== 'production' || env.DATA_ENCRYPTION_KEY !== DEVELOPMENT_ENCRYPTION_KEY,
    {
      path: ['DATA_ENCRYPTION_KEY'],
      message: 'is the public development key; generate a private one for production',
    },
  );

type ParsedEnv = z.infer<typeof envSchema>;

export type AppConfig = Omit<ParsedEnv, 'WEBHOOK_ALLOW_PRIVATE_ADDRESSES'> & {
  WEBHOOK_ALLOW_PRIVATE_ADDRESSES: boolean;
};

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
  return {
    ...result.data,
    WEBHOOK_ALLOW_PRIVATE_ADDRESSES:
      result.data.WEBHOOK_ALLOW_PRIVATE_ADDRESSES ?? result.data.NODE_ENV !== 'production',
  };
}

/** Reads `.env` when present (local development), then validates `process.env`. */
export function loadConfig(): AppConfig {
  if (existsSync('.env')) {
    process.loadEnvFile('.env');
  }
  return parseEnv(process.env);
}
