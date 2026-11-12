import type { Mode } from '../../generated/prisma/client.js';

/** A merchant signed in to the dashboard. Set by `SessionGuard`. */
export interface MerchantSession {
  merchantId: string;
  token: string;
}

/**
 * Whoever is using the merchant API: the merchant's server with an API key, or
 * the merchant themselves through the dashboard. Set by `MerchantApiGuard`.
 */
export interface ApiCaller {
  merchantId: string;
  /** Test callers only ever see test data, live callers only live data. */
  mode: Mode;
  /** Present when the caller used an API key; absent for a dashboard session. */
  apiKeyId?: string;
}

// Express exposes this global namespace for adding fields to its Request type.
declare global {
  namespace Express {
    interface Request {
      merchantSession?: MerchantSession;
      apiCaller?: ApiCaller;
    }
  }
}
