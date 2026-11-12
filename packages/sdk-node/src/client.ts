import { PayGateError } from './errors.js';
import { HttpClient, type RequestOptions } from './http.js';
import type {
  Account,
  Event,
  EventType,
  ListParams,
  MatchResponse,
  Mode,
  Order,
  OrderCreateParams,
  Page,
  Payment,
  PaymentMethod,
  PaymentStatus,
  PaymentSummary,
  Refund,
  RefundCreateParams,
  StatementEntry,
} from './types.js';
import { constructEvent } from './webhooks.js';

export interface PayGateOptions {
  /** The key's public half, e.g. `pg_test_...`. */
  keyId: string;
  /** The key's secret half. Keep it on your server. */
  keySecret: string;
  /** Where the PayGate API lives. Defaults to `http://localhost:3000`. */
  baseUrl?: string;
  /** How long to wait for each response. Defaults to 30 seconds. */
  timeoutMs?: number;
  /** Retries after a network failure, rate limit or server error. Defaults to 2. */
  maxRetries?: number;
  /** For tests: a replacement for the global `fetch`. */
  fetch?: typeof globalThis.fetch;
  /** For tests: a replacement for the wait between retries. */
  sleep?: (ms: number) => Promise<void>;
}

const KEY_ID = /^pg_(test|live)_[0-9A-Za-z]+$/;
const id = encodeURIComponent;

/**
 * Client for the PayGate API.
 *
 * ```ts
 * const paygate = new PayGate({ keyId: 'pg_test_...', keySecret: '...' });
 * const order = await paygate.orders.create({ amount: 49950, receipt: 'INV-42' });
 * ```
 */
export class PayGate {
  /** Whether this client works on test or live data, as decided by its key. */
  readonly mode: Mode;

  private readonly http: HttpClient;

  constructor(options: PayGateOptions) {
    const mode = KEY_ID.exec(options.keyId ?? '')?.[1];
    if (!mode) {
      throw new PayGateError('keyId must be a PayGate key id, starting with pg_test_ or pg_live_');
    }
    if (!options.keySecret) {
      throw new PayGateError('keySecret is required');
    }
    this.mode = mode as Mode;
    this.http = new HttpClient({
      keyId: options.keyId,
      keySecret: options.keySecret,
      baseUrl: (options.baseUrl ?? 'http://localhost:3000').replace(/\/$/, ''),
      timeoutMs: options.timeoutMs ?? 30_000,
      maxRetries: options.maxRetries ?? 2,
      fetch: options.fetch ?? globalThis.fetch,
      sleep: options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms))),
    });
  }

  /** Checks that the key works. */
  readonly account = {
    get: (): Promise<Account> => this.http.get('/account'),
  };

  /** An order is your request to be paid a fixed amount. */
  readonly orders = {
    create: (params: OrderCreateParams, options?: RequestOptions): Promise<Order> =>
      this.http.post('/orders', params, options),
    get: (orderId: string): Promise<Order> => this.http.get(`/orders/${id(orderId)}`),
    list: (params: ListParams & { receipt?: string } = {}): Promise<Page<Order>> =>
      this.http.get('/orders', params),
  };

  /** A payment is one attempt by a customer to pay an order. */
  readonly payments = {
    /** Starts a payment and returns how the customer pays you. */
    create: (
      orderId: string,
      params: { method: PaymentMethod },
      options?: RequestOptions,
    ): Promise<Payment> => this.http.post(`/orders/${id(orderId)}/payments`, params, options),
    get: (paymentId: string): Promise<Payment> => this.http.get(`/payments/${id(paymentId)}`),
    list: (
      params: ListParams & { order_id?: string; status?: PaymentStatus } = {},
    ): Promise<Page<PaymentSummary>> => this.http.get('/payments', params),
    /** Records the bank reference a customer gives after paying. Not proof of payment. */
    submitUtr: (paymentId: string, utr: string, options?: RequestOptions): Promise<Payment> =>
      this.http.post(`/payments/${id(paymentId)}/utr`, { utr }, options),
    /** You have seen the money in your account. Marks the order paid. */
    confirm: (
      paymentId: string,
      params: { utr?: string } = {},
      options?: RequestOptions,
    ): Promise<Payment> => this.http.post(`/payments/${id(paymentId)}/confirm`, params, options),
    /** You checked and the money did not arrive. */
    reject: (
      paymentId: string,
      params: { reason?: string } = {},
      options?: RequestOptions,
    ): Promise<Payment> => this.http.post(`/payments/${id(paymentId)}/reject`, params, options),
    /** Test keys only: makes a test payment succeed or fail. */
    simulate: (
      paymentId: string,
      outcome: 'success' | 'failure',
      options?: RequestOptions,
    ): Promise<Payment> =>
      this.http.post(`/payments/${id(paymentId)}/simulate`, { outcome }, options),
  };

  /** Refunds are recorded here and sent by you, from your own bank. */
  readonly refunds = {
    create: (
      paymentId: string,
      params: RefundCreateParams = {},
      options?: RequestOptions,
    ): Promise<Refund> => this.http.post(`/payments/${id(paymentId)}/refunds`, params, options),
    get: (refundId: string): Promise<Refund> => this.http.get(`/refunds/${id(refundId)}`),
    list: (params: ListParams & { payment_id?: string } = {}): Promise<Page<Refund>> =>
      this.http.get('/refunds', params),
    /** You have sent the money back. */
    markProcessed: (refundId: string, utr: string, options?: RequestOptions): Promise<Refund> =>
      this.http.post(`/refunds/${id(refundId)}/processed`, { utr }, options),
    cancel: (refundId: string, options?: RequestOptions): Promise<Refund> =>
      this.http.post(`/refunds/${id(refundId)}/cancel`, {}, options),
  };

  readonly reconciliation = {
    /** Captures the payments proven by credit lines from your bank statement. Up to 500 lines. */
    match: (entries: StatementEntry[]): Promise<MatchResponse> =>
      this.http.post('/reconciliation/match', { entries }),
  };

  /** Everything that happened on your account, whether or not a webhook reached you. */
  readonly events = {
    get: (eventId: string): Promise<Event> => this.http.get(`/events/${id(eventId)}`),
    list: (params: ListParams & { type?: EventType } = {}): Promise<Page<Event>> =>
      this.http.get('/events', params),
  };

  /** Needs no API key, so it is also available without creating a client. */
  static readonly webhooks = { constructEvent };
  readonly webhooks = PayGate.webhooks;
}
