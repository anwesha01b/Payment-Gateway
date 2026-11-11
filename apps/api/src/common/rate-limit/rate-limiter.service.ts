import { Injectable, Logger } from '@nestjs/common';
import { RedisService } from '../../infra/redis/redis.service.js';

export interface RateLimitRule {
  /** Requests allowed per window. */
  limit: number;
  windowSeconds: number;
}

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  /** Seconds until the current window ends. */
  resetSeconds: number;
}

// Increment and set the expiry in one atomic step, so a crash between the two
// can never leave a counter that lives forever.
const CONSUME_SCRIPT = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then
  redis.call('EXPIRE', KEYS[1], ARGV[1])
end
return { count, redis.call('TTL', KEYS[1]) }
`;

export const RATE_LIMIT_KEY_PREFIX = 'rl:';

/** Fixed-window counter in Redis, shared by every API instance. */
@Injectable()
export class RateLimiterService {
  private readonly logger = new Logger(RateLimiterService.name);

  constructor(private readonly redis: RedisService) {}

  async consume(key: string, rule: RateLimitRule): Promise<RateLimitResult> {
    try {
      const [count, ttl] = (await this.redis.client.eval(
        CONSUME_SCRIPT,
        1,
        `${RATE_LIMIT_KEY_PREFIX}${key}`,
        rule.windowSeconds,
      )) as [number, number];

      return {
        allowed: count <= rule.limit,
        limit: rule.limit,
        remaining: Math.max(0, rule.limit - count),
        resetSeconds: ttl > 0 ? ttl : rule.windowSeconds,
      };
    } catch (error) {
      // Fail open: a Redis outage must not take payments down with it.
      this.logger.warn(`Rate limiter unavailable, allowing request: ${String(error)}`);
      return {
        allowed: true,
        limit: rule.limit,
        remaining: rule.limit,
        resetSeconds: rule.windowSeconds,
      };
    }
  }
}
