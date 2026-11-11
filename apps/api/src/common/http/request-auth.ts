import type { Mode } from '../../generated/prisma/client.js';

/** A merchant signed in to the dashboard. Set by `SessionGuard`. */
export interface MerchantSession {
  merchantId: string;
  token: string;
}

/** A merchant's server calling with an API key. Set by `ApiKeyGuard`. */
export interface ApiCaller {
  merchantId: string;
  apiKeyId: string;
  /** Test keys only ever see test data, live keys only live data. */
  mode: Mode;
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
