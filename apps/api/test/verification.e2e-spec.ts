import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { PrismaService } from '../src/infra/prisma/prisma.service.js';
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
} from './support/test-app.js';

describe('Confirming payments (e2e)', () => {
  let app: NestExpressApplication;
  let merchant: TestMerchant;
  let key: TestApiKey;
  const http = () => request(app.getHttpServer());

  const post = (path: string, body: object = {}, as = key) =>
    http().post(`/v1${path}`).auth(as.keyId, as.secret).send(body);
  const getOrder = async (id: string) =>
    (await http().get(`/v1/orders/${id}`).auth(key.keyId, key.secret).expect(200)).body;

  beforeAll(async () => {
    app = await createTestApp();
  });

  beforeEach(async () => {
    await resetRateLimits(app);
    merchant = await signUpMerchant(app);
    key = await createApiKey(app, merchant);
  });

  afterAll(async () => {
    await deleteTestMerchants(app);
    await app.close();
  });

  describe('the customer submits a bank reference', () => {
    it('moves the payment to pending verification without marking the order paid', async () => {
      const payment = await startPayment(app, key);

      const response = await post(`/payments/${payment.id}/utr`, { utr: ' 412345678901 ' }).expect(
        200,
      );

      expect(response.body).toMatchObject({
        status: 'pending_verification',
        utr: '412345678901',
        verification_source: null,
        captured_at: null,
        instructions: null,
      });
      expect((await getOrder(payment.orderId)).status).toBe('attempted');
      expect(await eventTypes(app, merchant.id)).toEqual(['payment.pending_verification']);
    });

    it('lets the customer correct a mistyped reference', async () => {
      const payment = await startPayment(app, key);
      await post(`/payments/${payment.id}/utr`, { utr: '412345678901' }).expect(200);
      const corrected = await post(`/payments/${payment.id}/utr`, { utr: '412345678902' }).expect(
        200,
      );
      expect(corrected.body.utr).toBe('412345678902');
    });

    it('refuses a reference already used for another payment', async () => {
      const first = await startPayment(app, key);
      const second = await startPayment(app, key);
      await post(`/payments/${first.id}/utr`, { utr: '412345678901' }).expect(200);

      const response = await post(`/payments/${second.id}/utr`, { utr: '412345678901' }).expect(
        409,
      );

      expect(response.body.error).toMatchObject({ code: 'CONFLICT_ERROR', field: 'utr' });
      const row = await app
        .get(PrismaService)
        .payment.findUniqueOrThrow({ where: { id: second.id } });
      expect(row).toMatchObject({ status: 'created', utr: null });
    });

    it.each(['', 'short', 'has spaces 12', 'x'.repeat(23), '4123-4567-8901'])(
      'rejects the malformed reference %j',
      async (utr) => {
        const payment = await startPayment(app, key);
        const response = await post(`/payments/${payment.id}/utr`, { utr }).expect(400);
        expect(response.body.error.field).toBe('utr');
      },
    );
  });

  describe('the merchant confirms or rejects', () => {
    it('captures the payment and marks the order paid', async () => {
      const payment = await startPayment(app, key, 129900);
      await post(`/payments/${payment.id}/utr`, { utr: '412345678901' }).expect(200);

      const response = await post(`/payments/${payment.id}/confirm`).expect(200);

      expect(response.body).toMatchObject({
        status: 'captured',
        utr: '412345678901',
        verification_source: 'merchant_manual',
        captured_at: expect.any(String),
      });
      expect(await getOrder(payment.orderId)).toMatchObject({
        status: 'paid',
        amount_paid: 129900,
        amount_due: 0,
      });
      expect(await eventTypes(app, merchant.id)).toEqual([
        'payment.pending_verification',
        'payment.captured',
        'order.paid',
      ]);
    });

    it('can confirm a payment the customer never reported, supplying the reference', async () => {
      const payment = await startPayment(app, key);
      const response = await post(`/payments/${payment.id}/confirm`, {
        utr: 'hdfcn52026111100',
      }).expect(200);
      expect(response.body).toMatchObject({ status: 'captured', utr: 'HDFCN52026111100' });
    });

    it('records the payload of the captured event as the API presents the payment', async () => {
      const payment = await startPayment(app, key);
      await post(`/payments/${payment.id}/confirm`).expect(200);
      const event = await app.get(PrismaService).event.findFirstOrThrow({
        where: { merchantId: merchant.id, type: 'payment.captured' },
      });
      expect(event).toMatchObject({ id: expect.stringMatching(/^evt_/), mode: 'test' });
      expect(event.payload).toMatchObject({ id: payment.id, status: 'captured' });
    });

    it('refuses to confirm twice', async () => {
      const payment = await startPayment(app, key);
      await post(`/payments/${payment.id}/confirm`).expect(200);
      const again = await post(`/payments/${payment.id}/confirm`).expect(409);
      expect(again.body.error.description).toContain('already captured');
      expect(await eventTypes(app, merchant.id)).toEqual(['payment.captured', 'order.paid']);
    });

    it('captures only one payment when two confirmations race', async () => {
      const payment = await startPayment(app, key);
      const statuses = (
        await Promise.all([
          post(`/payments/${payment.id}/confirm`),
          post(`/payments/${payment.id}/confirm`),
          post(`/payments/${payment.id}/confirm`),
        ])
      ).map((response) => response.status);

      expect(statuses.sort()).toEqual([200, 409, 409]);
      expect(await eventTypes(app, merchant.id)).toEqual(['payment.captured', 'order.paid']);
    });

    it('lets only one payment pay an order', async () => {
      const first = await startPayment(app, key);
      const second = await post(`/orders/${first.orderId}/payments`, { method: 'upi' }).expect(201);
      await post(`/payments/${first.id}/confirm`).expect(200);

      const response = await post(`/payments/${second.body.id}/confirm`).expect(409);
      expect(response.body.error.description).toContain('already paid by another payment');
      await post(`/payments/${second.body.id}/utr`, { utr: '412345678901' }).expect(409);
    });

    it('rejecting fails the payment and leaves the order open for another try', async () => {
      const payment = await startPayment(app, key);
      await post(`/payments/${payment.id}/utr`, { utr: '412345678901' }).expect(200);

      const response = await post(`/payments/${payment.id}/reject`, {
        reason: 'No such credit in our account',
      }).expect(200);

      expect(response.body).toMatchObject({
        status: 'failed',
        failure_code: 'rejected_by_merchant',
        failure_reason: 'No such credit in our account',
      });
      expect((await getOrder(payment.orderId)).status).toBe('attempted');
      await post(`/orders/${payment.orderId}/payments`, { method: 'upi' }).expect(201);
      expect(await eventTypes(app, merchant.id)).toContain('payment.failed');
    });

    it('can still capture a rejected payment if the money turns up after all', async () => {
      const payment = await startPayment(app, key);
      await post(`/payments/${payment.id}/reject`).expect(200);
      const response = await post(`/payments/${payment.id}/confirm`).expect(200);
      expect(response.body).toMatchObject({
        status: 'captured',
        failure_code: null,
        failure_reason: null,
      });
    });

    it('captures money that arrives after the order deadline', async () => {
      const payment = await startPayment(app, key);
      await app.get(PrismaService).order.update({
        where: { id: payment.orderId },
        data: { expiresAt: new Date(Date.now() - 60_000) },
      });
      expect((await getOrder(payment.orderId)).status).toBe('expired');

      await post(`/payments/${payment.id}/confirm`).expect(200);
      expect((await getOrder(payment.orderId)).status).toBe('paid');
    });
  });

  describe('the test-mode simulator', () => {
    it('makes a test payment succeed', async () => {
      const payment = await startPayment(app, key);
      const response = await post(`/payments/${payment.id}/simulate`, {
        outcome: 'success',
      }).expect(200);
      expect(response.body).toMatchObject({
        status: 'captured',
        verification_source: 'simulator',
        utr: expect.stringMatching(/^SIM[0-9A-Z]{12}$/),
      });
      expect((await getOrder(payment.orderId)).status).toBe('paid');
    });

    it('makes a test payment fail', async () => {
      const payment = await startPayment(app, key);
      const response = await post(`/payments/${payment.id}/simulate`, {
        outcome: 'failure',
      }).expect(200);
      expect(response.body).toMatchObject({ status: 'failed', failure_code: 'simulated_failure' });
    });

    it('is refused with a live key', async () => {
      const liveKey = await createApiKey(app, merchant, 'live');
      await http()
        .post('/v1/receiving-accounts')
        .set('authorization', `Bearer ${merchant.token}`)
        .send({ type: 'upi', payee_name: 'Asha', vpa: 'asha@ybl' })
        .expect(201);
      const payment = await startPayment(app, liveKey);

      const response = await post(
        `/payments/${payment.id}/simulate`,
        { outcome: 'success' },
        liveKey,
      ).expect(400);
      expect(response.body.error.description).toContain('test key');
    });

    it('rejects an unknown outcome', async () => {
      const payment = await startPayment(app, key);
      await post(`/payments/${payment.id}/simulate`, { outcome: 'maybe' }).expect(400);
    });
  });

  it('hides payments from other merchants and from the other mode', async () => {
    const payment = await startPayment(app, key);
    const liveKey = await createApiKey(app, merchant, 'live');
    const otherKey = await createApiKey(app, await signUpMerchant(app));

    for (const outsider of [liveKey, otherKey]) {
      await post(`/payments/${payment.id}/confirm`, {}, outsider).expect(404);
      await post(`/payments/${payment.id}/reject`, {}, outsider).expect(404);
      await post(`/payments/${payment.id}/utr`, { utr: '412345678901' }, outsider).expect(404);
    }
    const row = await app
      .get(PrismaService)
      .payment.findUniqueOrThrow({ where: { id: payment.id } });
    expect(row.status).toBe('created');
  });

  it('filters the payment list by status', async () => {
    const waiting = await startPayment(app, key);
    const paid = await startPayment(app, key);
    await post(`/payments/${paid.id}/confirm`).expect(200);

    const list = async (status: string) =>
      (
        await http().get(`/v1/payments?status=${status}`).auth(key.keyId, key.secret).expect(200)
      ).body.items.map((item: { id: string }) => item.id);
    expect(await list('captured')).toEqual([paid.id]);
    expect(await list('created')).toEqual([waiting.id]);
    await http().get('/v1/payments?status=nope').auth(key.keyId, key.secret).expect(400);
  });
});
