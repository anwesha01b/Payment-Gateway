import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import {
  createApiKey,
  createTestApp,
  deleteTestMerchants,
  resetRateLimits,
  signUpMerchant,
  startPayment,
  type TestMerchant,
} from './support/test-app.js';

describe('Dashboard access to the merchant API (e2e)', () => {
  let app: NestExpressApplication;
  let merchant: TestMerchant;
  const http = () => request(app.getHttpServer());

  /** A request as the dashboard makes it: session token plus the mode being viewed. */
  const dashboard = (
    method: 'get' | 'post',
    path: string,
    mode?: string,
    owner: TestMerchant = merchant,
  ) => {
    const call = http()[method](`/v1${path}`).set('authorization', `Bearer ${owner.token}`);
    return mode ? call.set('x-paygate-mode', mode) : call;
  };

  beforeAll(async () => {
    app = await createTestApp();
  });

  beforeEach(async () => {
    await resetRateLimits(app);
    merchant = await signUpMerchant(app);
  });

  afterAll(async () => {
    await deleteTestMerchants(app);
    await app.close();
  });

  it('lets a signed-in merchant use the API without an API key', async () => {
    const order = await dashboard('post', '/orders', 'test').send({ amount: 49950 }).expect(201);
    const fetched = await dashboard('get', `/orders/${order.body.id}`, 'test').expect(200);
    expect(fetched.body.id).toBe(order.body.id);
  });

  it('works in the mode named by the header, and in test mode by default', async () => {
    const testOrder = await dashboard('post', '/orders').send({ amount: 100 }).expect(201);
    const liveOrder = await dashboard('post', '/orders', 'live').send({ amount: 200 }).expect(201);

    const ids = async (mode?: string) =>
      (await dashboard('get', '/orders', mode).expect(200)).body.items.map(
        (order: { id: string }) => order.id,
      );
    expect(await ids()).toEqual([testOrder.body.id]);
    expect(await ids('test')).toEqual([testOrder.body.id]);
    expect(await ids('live')).toEqual([liveOrder.body.id]);

    const account = await dashboard('get', '/account', 'live').expect(200);
    expect(account.body).toMatchObject({ merchant_id: merchant.id, mode: 'live' });
  });

  it('sees the same data as the merchant’s API key', async () => {
    const key = await createApiKey(app, merchant);
    const payment = await startPayment(app, key);

    const confirmed = await dashboard('post', `/payments/${payment.id}/confirm`, 'test')
      .send({})
      .expect(200);
    expect(confirmed.body.status).toBe('captured');

    const viaKey = await http()
      .get(`/v1/payments/${payment.id}`)
      .auth(key.keyId, key.secret)
      .expect(200);
    expect(viaKey.body.status).toBe('captured');
  });

  it('rejects an unknown mode', async () => {
    const response = await dashboard('get', '/orders', 'staging').expect(400);
    expect(response.body.error.description).toContain('x-paygate-mode');
  });

  it('rejects a made-up or signed-out session', async () => {
    await http()
      .get('/v1/orders')
      .set('authorization', 'Bearer sess_0000000000000000000000000000000000000000')
      .expect(401);

    await dashboard('post', '/auth/logout').expect(204);
    await dashboard('get', '/orders', 'test').expect(401);
  });

  it('never shows one merchant another merchant’s data', async () => {
    const order = await dashboard('post', '/orders', 'test').send({ amount: 100 }).expect(201);
    const other = await signUpMerchant(app);

    await dashboard('get', `/orders/${order.body.id}`, 'test', other).expect(404);
    const list = await dashboard('get', '/orders', 'test', other).expect(200);
    expect(list.body.items).toEqual([]);
  });

  describe('GET /v1/dashboard/summary', () => {
    it('starts at zero', async () => {
      const response = await dashboard('get', '/dashboard/summary', 'test').expect(200);
      const zero = { count: 0, amount: 0 };
      expect(response.body).toEqual({
        window_days: 30,
        captured: zero,
        pending_verification: zero,
        open_orders: zero,
        pending_refunds: zero,
      });
    });

    it('adds up what needs attention and what was received, per mode', async () => {
      const key = await createApiKey(app, merchant);
      const post = (path: string, body: object = {}) =>
        http().post(`/v1${path}`).auth(key.keyId, key.secret).send(body).expect(200);

      const paid = await startPayment(app, key, 100_000);
      await post(`/payments/${paid.id}/simulate`, { outcome: 'success' });
      await http()
        .post(`/v1/payments/${paid.id}/refunds`)
        .auth(key.keyId, key.secret)
        .send({ amount: 25_000 })
        .expect(201);

      const claimed = await startPayment(app, key, 40_000);
      await post(`/payments/${claimed.id}/utr`, { utr: '412345678901' });
      await startPayment(app, key, 7_000);

      const summary = await dashboard('get', '/dashboard/summary', 'test').expect(200);
      expect(summary.body).toMatchObject({
        captured: { count: 1, amount: 100_000 },
        pending_verification: { count: 1, amount: 40_000 },
        // The paid order is closed; the other two are still open.
        open_orders: { count: 2, amount: 47_000 },
        pending_refunds: { count: 1, amount: 25_000 },
      });

      const live = await dashboard('get', '/dashboard/summary', 'live').expect(200);
      expect(live.body.captured).toEqual({ count: 0, amount: 0 });
    });

    it('requires signing in', async () => {
      await http().get('/v1/dashboard/summary').expect(401);
    });
  });
});
