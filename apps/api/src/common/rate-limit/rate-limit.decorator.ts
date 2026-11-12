import { SetMetadata } from '@nestjs/common';
import type { RateLimitRule } from './rate-limiter.service.js';

export const RATE_LIMIT_METADATA = 'paygate:rate-limit';
export const SKIP_RATE_LIMIT_METADATA = 'paygate:skip-rate-limit';

export interface NamedRateLimit extends RateLimitRule {
  /** Endpoints sharing a name share one counter per client. */
  name: string;
}

/** Applied to every route that does not declare its own limit. */
export const DEFAULT_RATE_LIMIT: NamedRateLimit = {
  name: 'default',
  limit: 300,
  windowSeconds: 60,
};

/** Sign-up and login: strict, to slow down password guessing and account spam. */
export const AUTH_RATE_LIMIT: NamedRateLimit = { name: 'auth', limit: 10, windowSeconds: 60 };

/** The hosted checkout page, which polls for the payment's status. */
export const CHECKOUT_RATE_LIMIT: NamedRateLimit = {
  name: 'checkout',
  limit: 120,
  windowSeconds: 60,
};

/** Reference numbers typed in by a customer: few are needed, and guessing must be slow. */
export const CHECKOUT_UTR_RATE_LIMIT: NamedRateLimit = {
  name: 'checkout-utr',
  limit: 10,
  windowSeconds: 60,
};

/** Per API key, applied after the key is authenticated. */
export const API_KEY_RATE_LIMIT: RateLimitRule = { limit: 600, windowSeconds: 60 };

/** Overrides the default per-client-address limit for a route or controller. */
export const RateLimit = (rule: NamedRateLimit) => SetMetadata(RATE_LIMIT_METADATA, rule);

/** For infrastructure endpoints such as health probes. */
export const SkipRateLimit = () => SetMetadata(SKIP_RATE_LIMIT_METADATA, true);
