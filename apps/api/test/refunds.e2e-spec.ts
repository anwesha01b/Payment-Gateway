import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import {
  createApiKey,
  createTestApp,
  deleteTestMerchants,
  eventTypes,
  resetRateLimits,
  signUpMerchant,
  startPayment,
  type TestApiKey,
  type TestMerchant,
  type TestPayment,
} from './support/test-app.js';

describe('Refunds (e2e)', () => {
  let app: NestExpressApplication;
  let merchant: TestMerchant;
  let key: TestApiKey;
  let payment: TestPayment;
  const http = () => request(app.getHttpServer());

  const post = (path: string, body: object = {}, as = key) =>
    http().post(`/v1${path}`).auth(as.keyId, as.secret).send(body);
  const refund = (body: object = {}, paymentId = payment.id) =>
    post(`/payments/${paymentId}/refunds`, body);
  const getPayment = async () =>
    (await http().get(`/v1/payments/${payment.id}`).auth(key.keyId, key.secret).expect(200)).body;

  beforeAll(async () => {
    app = await createTestApp();
  });

  beforeEach(async () => {
    await resetRateLimits(app);
    merchant = await signUpMerchant(app);
    key = await createApiKey(app, merchant);
    payment = await startPayment(app, key, 100_000);
    await post(`/payments/${payment.id}/simulate`, { outcome: 'success' }).expect(200);
  });

  afterAll(async () => {
    await deleteTestMerchants(app);
    await app.close();
  });

  it('records a full refund as pending until the merchant sends the money', async () => {
    const response = await refund({ notes: { reason: 'Customer returned the item' } }).expect(201);

    expect(response.body).toEqual({
      id: expect.stringMatching(/^rfnd_[0-9A-Za-z]{16}$/),
      payment_id: payment.id,
      amount: 100_000,
      currency: 'INR',
      status: 'pending',
      utr: null,
      notes: { reason: 'Customer returned the item' },
      created_at: expect.any(String),
    });
    expect(await getPayment()).toMatchObject({
      status: 'captured',
      amount_refunded: 100_000,
      refund_status: 'full',
    });
  });

  it('marks a refund processed once the merchant gives the transfer reference', async () => {
    const created = await refund({ amount: 25_000 }).expect(201);

    const response = await post(`/refunds/${created.body.id}/processed`, {
      utr: '512345678901',
    }).expect(200);

    expect(response.body).toMatchObject({ status: 'processed', utr: '512345678901' });
    await post(`/refunds/${created.body.id}/processed`, { utr: '512345678901' }).expect(409);
    expect(await eventTypes(app, merchant.id)).toEqual([
      'payment.captured',
      'order.paid',
      'refund.created',
      'refund.processed',
    ]);
  });

  it('records a refund the merchant has already sent as processed straight away', async () => {
    const response = await refund({ amount: 25_000, utr: '512345678901' }).expect(201);
    expect(response.body).toMatchObject({ status: 'processed', utr: '512345678901' });
    expect(await eventTypes(app, merchant.id)).toEqual(
      expect.arrayContaining(['refund.created', 'refund.processed']),
    );
  });

  it('allows partial refunds up to the amount paid, and no further', async () => {
    await refund({ amount: 30_000 }).expect(201);
    expect(await getPayment()).toMatchObject({ amount_refunded: 30_000, refund_status: 'partial' });

    const tooMuch = await refund({ amount: 70_001 }).expect(400);
    expect(tooMuch.body.error).toMatchObject({ field: 'amount' });
    expect(tooMuch.body.error.description).toContain('70000');

    // With no amount, the rest is refunded.
    const rest = await refund().expect(201);
    expect(rest.body.amount).toBe(70_000);
    expect(await getPayment()).toMatchObject({ amount_refunded: 100_000, refund_status: 'full' });

    const nothingLeft = await refund({ amount: 1 }).expect(400);
    expect(nothingLeft.body.error.description).toContain('refunded in full');
  });

  it('cannot be overdrawn by refunds requested at the same moment', async () => {
    const responses = await Promise.all([
      refund({ amount: 60_000 }),
      refund({ amount: 60_000 }),
      refund({ amount: 60_000 }),
    ]);
    expect(responses.map((r) => r.status).sort()).toEqual([201, 400, 400]);
    expect((await getPayment()).amount_refunded).toBe(60_000);
  });

  it('cancelling a pending refund makes its amount refundable again', async () => {
    const created = await refund({ amount: 40_000 }).expect(201);

    const cancelled = await post(`/refunds/${created.body.id}/cancel`).expect(200);

    expect(cancelled.body.status).toBe('failed');
    expect(await getPayment()).toMatchObject({ amount_refunded: 0, refund_status: null });
    await post(`/refunds/${created.body.id}/cancel`).expect(409);
    await post(`/refunds/${created.body.id}/processed`, { utr: '512345678901' }).expect(409);
    await refund({ amount: 100_000 }).expect(201);
    expect(await eventTypes(app, merchant.id)).toContain('refund.failed');
  });

  it('cannot cancel a refund that was already sent', async () => {
    const created = await refund({ amount: 40_000, utr: '512345678901' }).expect(201);
    await post(`/refunds/${created.body.id}/cancel`).expect(409);
    expect((await getPayment()).amount_refunded).toBe(40_000);
  });

  it('refuses to refund a payment that was never captured', async () => {
    const unpaid = await startPayment(app, key);
    const response = await refund({}, unpaid.id).expect(400);
    expect(response.body.error.description).toContain('captured');
  });

  it.each([[{ amount: 0 }], [{ amount: 10.5 }], [{ amount: '500' }], [{ utr: 'x' }], [{ a: 1 }]])(
    'rejects the body %j',
    async (body) => {
      await refund(body).expect(400);
    },
  );

  it('does not create a second refund when the request is retried', async () => {
    const send = () => refund({ amount: 10_000 }).set('idempotency-key', 'refund-once');
    const first = await send().expect(201);
    const second = await send().expect(201);
    expect(second.body.id).toBe(first.body.id);
    expect((await getPayment()).amount_refunded).toBe(10_000);
  });

  it('fetches and lists refunds, newest first, optionally for one payment', async () => {
    const first = await refund({ amount: 10_000 }).expect(201);
    const second = await refund({ amount: 20_000 }).expect(201);
    const other = await startPayment(app, key);
    await post(`/payments/${other.id}/simulate`, { outcome: 'success' }).expect(200);
    const third = await refund({ amount: 100 }, other.id).expect(201);
    const get = (path: string) => http().get(`/v1${path}`).auth(key.keyId, key.secret).expect(200);

    expect((await get(`/refunds/${first.body.id}`)).body).toEqual(first.body);
    const ids = (r: { body: { items: Array<{ id: string }> } }) => r.body.items.map((i) => i.id);
    expect(ids(await get('/refunds'))).toEqual([third.body.id, second.body.id, first.body.id]);
    expect(ids(await get(`/refunds?payment_id=${payment.id}`))).toEqual([
      second.body.id,
      first.body.id,
    ]);
  });

  it('hides refunds from other merchants and from the other mode', async () => {
    const created = await refund({ amount: 10_000 }).expect(201);
    const liveKey = await createApiKey(app, merchant, 'live');
    const otherKey = await createApiKey(app, await signUpMerchant(app));

    for (const outsider of [liveKey, otherKey]) {
      const auth = [outsider.keyId, outsider.secret] as const;
      await http()
        .get(`/v1/refunds/${created.body.id}`)
        .auth(...auth)
        .expect(404);
      await post(`/refunds/${created.body.id}/cancel`, {}, outsider).expect(404);
      await post(`/payments/${payment.id}/refunds`, {}, outsider).expect(404);
      const list = await http()
        .get('/v1/refunds')
        .auth(...auth)
        .expect(200);
      expect(list.body.items).toEqual([]);
    }
    expect((await getPayment()).amount_refunded).toBe(10_000);
  });
});
