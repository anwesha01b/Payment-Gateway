import { randomUUID } from 'node:crypto';
import { PayGateApiError, PayGateConnectionError } from './errors.js';

export interface HttpClientOptions {
  keyId: string;
  keySecret: string;
  baseUrl: string;
  timeoutMs: number;
  maxRetries: number;
  fetch: typeof globalThis.fetch;
  /** Waits between retries. Replaceable so tests need not really wait. */
  sleep: (ms: number) => Promise<void>;
}

export interface RequestOptions {
  /**
   * Makes a write safe to repeat: the API performs it once and answers every
   * repeat with the first result. One is generated for each call if you do not
   * pass your own. Pass your own to stay safe across restarts of your process.
   */
  idempotencyKey?: string;
}

/** Filters for a list call. Keys whose value is undefined are left out of the URL. */
type Query = object;

const VERSION = '0.1.0';
const BASE_DELAY_MS = 250;
const MAX_DELAY_MS = 5000;

/** Sends authenticated requests to the API, with timeouts and safe retries. */
export class HttpClient {
  private readonly authorization: string;

  constructor(private readonly options: HttpClientOptions) {
    const credentials = `${options.keyId}:${options.keySecret}`;
    this.authorization = `Basic ${Buffer.from(credentials).toString('base64')}`;
  }

  get<T>(path: string, query?: Query): Promise<T> {
    return this.send<T>('GET', path + toQueryString(query));
  }

  post<T>(path: string, body: object = {}, options: RequestOptions = {}): Promise<T> {
    // Every write carries an idempotency key, which is what makes retrying it safe.
    return this.send<T>('POST', path, body, options.idempotencyKey ?? randomUUID());
  }

  private async send<T>(
    method: string,
    path: string,
    body?: object,
    idempotencyKey?: string,
  ): Promise<T> {
    const { maxRetries, sleep } = this.options;

    for (let attempt = 0; ; attempt++) {
      const isLastAttempt = attempt >= maxRetries;
      let response: Response;
      try {
        response = await this.options.fetch(`${this.options.baseUrl}/v1${path}`, {
          method,
          headers: {
            authorization: this.authorization,
            accept: 'application/json',
            'user-agent': `paygate-node/${VERSION}`,
            ...(body ? { 'content-type': 'application/json' } : {}),
            ...(idempotencyKey ? { 'idempotency-key': idempotencyKey } : {}),
          },
          body: body ? JSON.stringify(body) : undefined,
          signal: AbortSignal.timeout(this.options.timeoutMs),
        });
      } catch (error) {
        if (isLastAttempt) {
          throw new PayGateConnectionError(describeFailure(error, this.options.timeoutMs), error);
        }
        await sleep(backoff(attempt));
        continue;
      }

      if (response.ok) {
        return (response.status === 204 ? undefined : await response.json()) as T;
      }
      if (isRetryable(response.status) && !isLastAttempt) {
        await sleep(retryAfter(response) ?? backoff(attempt));
        continue;
      }
      throw await toApiError(response);
    }
  }
}

/** Server trouble and rate limits may pass; anything else will fail the same way again. */
function isRetryable(status: number): boolean {
  return status === 429 || status >= 500;
}

function backoff(attempt: number): number {
  const delay = Math.min(MAX_DELAY_MS, BASE_DELAY_MS * 2 ** attempt);
  // Randomised so many clients recovering together do not all retry at the same instant.
  return delay / 2 + Math.random() * (delay / 2);
}

function retryAfter(response: Response): number | null {
  const seconds = Number(response.headers.get('retry-after'));
  return Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds * 1000, MAX_DELAY_MS) : null;
}

async function toApiError(response: Response): Promise<PayGateApiError> {
  const payload = (await response.json().catch(() => null)) as {
    error?: { code?: string; description?: string; field?: string; request_id?: string };
  } | null;
  const error = payload?.error;
  return new PayGateApiError(
    error?.description ?? `PayGate answered with status ${response.status}`,
    response.status,
    error?.code ?? 'UNKNOWN_ERROR',
    error?.field,
    error?.request_id ?? response.headers.get('x-request-id') ?? undefined,
  );
}

function describeFailure(error: unknown, timeoutMs: number): string {
  if (error instanceof Error && error.name === 'TimeoutError') {
    return `PayGate did not answer within ${timeoutMs} ms`;
  }
  return `Could not reach PayGate: ${error instanceof Error ? error.message : String(error)}`;
}

function toQueryString(query: Query | undefined): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {})) {
    if (typeof value === 'string' || typeof value === 'number') {
      params.set(key, String(value));
    }
  }
  const text = params.toString();
  return text ? `?${text}` : '';
}
