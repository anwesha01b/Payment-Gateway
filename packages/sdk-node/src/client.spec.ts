import { describe, expect, it, vi } from 'vitest';
import { PayGate, PayGateApiError, PayGateConnectionError, PayGateError } from './index.js';

type FetchArgs = Parameters<typeof fetch>;

/** A PayGate client whose requests go to a scripted list of responses. */
function setup(...responses: Array<Response | Error>) {
  const queue = [...responses];
  const fetchMock = vi.fn(async (..._args: FetchArgs) => {
    const next = queue.shift();
    if (!next) {
      throw new Error('fetch called more often than the test scripted');
    }
    if (next instanceof Error) {
      throw next;
    }
    return next;
  });
  const sleep = vi.fn(async (_ms: number) => undefined);
  const paygate = new PayGate({
    keyId: 'pg_test_abc123',
    keySecret: 's3cret',
    baseUrl: 'https://api.paygate.example/',
    fetch: fetchMock as unknown as typeof fetch,
    sleep,
  });
  const call = (index = 0) => {
    const [url, init] = fetchMock.mock.calls[index]!;
    return {
      url: String(url),
      method: init?.method,
      headers: init?.headers as Record<string, string>,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    };
  };
  return { paygate, fetchMock, sleep, call };
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });

const apiError = (status: number, code: string, description: string, extra: object = {}) =>
  json({ error: { code, description, ...extra } }, status);

describe('PayGate client', () => {
  describe('construction', () => {
    it('reads the mode from the key id', () => {
      expect(setup().paygate.mode).toBe('test');
      expect(new PayGate({ keyId: 'pg_live_abc', keySecret: 'x' }).mode).toBe('live');
    });

    it.each([
      [{ keyId: 'rzp_test_abc', keySecret: 'x' }],
      [{ keyId: '', keySecret: 'x' }],
      [{ keyId: 'pg_test_abc', keySecret: '' }],
    ])('refuses bad credentials %j at once, before any request', (options) => {
      expect(() => new PayGate(options)).toThrow(PayGateError);
    });
  });

  describe('requests', () => {
    it('authenticates with the key over basic auth', async () => {
      const { paygate, call } = setup(json({ merchant_id: 'mer_1', name: 'Shop', mode: 'test' }));
      await paygate.account.get();
      expect(call().headers.authorization).toBe(
        `Basic ${Buffer.from('pg_test_abc123:s3cret').toString('base64')}`,
      );
      expect(call().url).toBe('https://api.paygate.example/v1/account');
    });

    it('sends a create as JSON and returns the parsed resource', async () => {
      const order = { id: 'order_1', amount: 49950 };
      const { paygate, call } = setup(json(order, 201));
      expect(await paygate.orders.create({ amount: 49950, receipt: 'INV-42' })).toEqual(order);
      expect(call()).toMatchObject({
        url: 'https://api.paygate.example/v1/orders',
        method: 'POST',
        body: { amount: 49950, receipt: 'INV-42' },
      });
      expect(call().headers['content-type']).toBe('application/json');
    });

    it('builds list queries, leaving out what was not given', async () => {
      const { paygate, call } = setup(json({ items: [], has_more: false }));
      await paygate.payments.list({ status: 'captured', limit: 5, order_id: undefined });
      expect(call().url).toBe('https://api.paygate.example/v1/payments?status=captured&limit=5');
      expect(call().method).toBe('GET');
    });

    it('escapes ids so they cannot change the request path', async () => {
      const { paygate, call } = setup(json({}));
      await paygate.orders.get('../payments?x=1');
      expect(call().url).toBe('https://api.paygate.example/v1/orders/..%2Fpayments%3Fx%3D1');
    });

    it.each([
      [
        'payments.create',
        (p: PayGate) => p.payments.create('order_1', { method: 'upi' }),
        '/orders/order_1/payments',
        { method: 'upi' },
      ],
      [
        'payments.submitUtr',
        (p: PayGate) => p.payments.submitUtr('pay_1', '412345678901'),
        '/payments/pay_1/utr',
        { utr: '412345678901' },
      ],
      [
        'payments.confirm',
        (p: PayGate) => p.payments.confirm('pay_1'),
        '/payments/pay_1/confirm',
        {},
      ],
      [
        'payments.reject',
        (p: PayGate) => p.payments.reject('pay_1', { reason: 'no' }),
        '/payments/pay_1/reject',
        { reason: 'no' },
      ],
      [
        'payments.simulate',
        (p: PayGate) => p.payments.simulate('pay_1', 'success'),
        '/payments/pay_1/simulate',
        { outcome: 'success' },
      ],
      [
        'refunds.create',
        (p: PayGate) => p.refunds.create('pay_1', { amount: 100 }),
        '/payments/pay_1/refunds',
        { amount: 100 },
      ],
      [
        'refunds.markProcessed',
        (p: PayGate) => p.refunds.markProcessed('rfnd_1', '512345678901'),
        '/refunds/rfnd_1/processed',
        { utr: '512345678901' },
      ],
      ['refunds.cancel', (p: PayGate) => p.refunds.cancel('rfnd_1'), '/refunds/rfnd_1/cancel', {}],
      [
        'reconciliation.match',
        (p: PayGate) => p.reconciliation.match([{ amount: 100, utr: '412345678901' }]),
        '/reconciliation/match',
        { entries: [{ amount: 100, utr: '412345678901' }] },
      ],
    ])('%s posts to the right place', async (_name, invoke, path, body) => {
      const { paygate, call } = setup(json({}));
      await invoke(paygate);
      expect(call()).toMatchObject({
        url: `https://api.paygate.example/v1${path}`,
        method: 'POST',
        body,
      });
    });
  });

  describe('idempotency', () => {
    it('gives every write its own idempotency key', async () => {
      const { paygate, call } = setup(json({}), json({}));
      await paygate.orders.create({ amount: 100 });
      await paygate.orders.create({ amount: 100 });
      const first = call(0).headers['idempotency-key'];
      expect(first).toMatch(/^[0-9a-f-]{36}$/);
      expect(call(1).headers['idempotency-key']).not.toBe(first);
    });

    it('uses the key you pass', async () => {
      const { paygate, call } = setup(json({}));
      await paygate.orders.create({ amount: 100 }, { idempotencyKey: 'cart-7-attempt-1' });
      expect(call().headers['idempotency-key']).toBe('cart-7-attempt-1');
    });

    it('does not send one on reads', async () => {
      const { paygate, call } = setup(json({}));
      await paygate.orders.get('order_1');
      expect(call().headers['idempotency-key']).toBeUndefined();
    });
  });

  describe('retries', () => {
    it('retries a server error with the same idempotency key, then succeeds', async () => {
      const { paygate, fetchMock, sleep, call } = setup(
        apiError(503, 'SERVICE_UNAVAILABLE_ERROR', 'down'),
        json({ id: 'order_1' }, 201),
      );
      expect(await paygate.orders.create({ amount: 100 })).toEqual({ id: 'order_1' });
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(sleep).toHaveBeenCalledTimes(1);
      // Same key on both attempts: this is what stops the retry creating a second order.
      expect(call(1).headers['idempotency-key']).toBe(call(0).headers['idempotency-key']);
    });

    it('retries after a network failure', async () => {
      const { paygate, fetchMock } = setup(new TypeError('fetch failed'), json({ id: 'order_1' }));
      expect(await paygate.orders.get('order_1')).toEqual({ id: 'order_1' });
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('waits as long as a rate limit asks, up to a cap', async () => {
      const { paygate, sleep } = setup(
        json({ error: { code: 'RATE_LIMIT_ERROR', description: 'slow down' } }, 429, {
          'retry-after': '2',
        }),
        json({ error: { code: 'RATE_LIMIT_ERROR', description: 'slow down' } }, 429, {
          'retry-after': '600',
        }),
        json({ items: [], has_more: false }),
      );
      await paygate.orders.list();
      expect(sleep.mock.calls.map(([ms]) => ms)).toEqual([2000, 5000]);
    });

    it('gives up after the configured number of retries', async () => {
      const failure = () => apiError(500, 'SERVER_ERROR', 'boom');
      const { paygate, fetchMock } = setup(failure(), failure(), failure());
      await expect(paygate.orders.get('order_1')).rejects.toMatchObject({ status: 500 });
      expect(fetchMock).toHaveBeenCalledTimes(3);
    });

    it.each([400, 401, 404, 409])('does not retry a %i, which would fail again', async (status) => {
      const { paygate, fetchMock, sleep } = setup(apiError(status, 'SOME_ERROR', 'no'));
      await expect(paygate.orders.create({ amount: 1 })).rejects.toBeInstanceOf(PayGateApiError);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(sleep).not.toHaveBeenCalled();
    });
  });

  describe('errors', () => {
    it('turns an API error into a PayGateApiError with everything needed to act on it', async () => {
      const { paygate } = setup(
        apiError(400, 'BAD_REQUEST_ERROR', 'amount must be a whole number of paise', {
          field: 'amount',
          request_id: 'req_123',
        }),
      );
      const error = await paygate.orders.create({ amount: 1.5 }).catch((caught) => caught);
      expect(error).toBeInstanceOf(PayGateApiError);
      expect(error).toMatchObject({
        name: 'PayGateApiError',
        message: 'amount must be a whole number of paise',
        status: 400,
        code: 'BAD_REQUEST_ERROR',
        field: 'amount',
        requestId: 'req_123',
      });
    });

    it('copes with an error response that is not JSON', async () => {
      const { paygate } = setup(
        new Response('<html>Bad Gateway</html>', {
          status: 400,
          headers: { 'x-request-id': 'r1' },
        }),
      );
      await expect(paygate.orders.get('order_1')).rejects.toMatchObject({
        status: 400,
        code: 'UNKNOWN_ERROR',
        requestId: 'r1',
      });
    });

    it('reports an unreachable API as a connection error, keeping the cause', async () => {
      const cause = new TypeError('fetch failed');
      const { paygate } = setup(cause, cause, cause);
      const error = await paygate.orders.get('order_1').catch((caught) => caught);
      expect(error).toBeInstanceOf(PayGateConnectionError);
      expect(error.message).toContain('Could not reach PayGate');
      expect(error.cause).toBe(cause);
    });

    it('reports a timeout in plain words', async () => {
      const timeout = Object.assign(new Error('aborted'), { name: 'TimeoutError' });
      const { paygate } = setup(timeout, timeout, timeout);
      await expect(paygate.orders.get('order_1')).rejects.toThrow(/did not answer within 30000 ms/);
    });
  });
});
