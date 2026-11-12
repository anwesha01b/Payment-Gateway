import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { PrismaService } from '../src/infra/prisma/prisma.service.js';
import {
  createApiKey,
  createTestApp,
  deleteTestMerchants,
  resetRateLimits,
  signUpMerchant,
  type TestApiKey,
  type TestMerchant,
} from './support/test-app.js';

describe('Hosted checkout API (e2e)', () => {
  let app: NestExpressApplication;
  let merchant: TestMerchant;
  let testKey: TestApiKey;
  let liveKey: TestApiKey;
  const http = () => request(app.getHttpServer());
  const prisma = () => app.get(PrismaService);

  async function createOrder(key = testKey, body: object = {}) {
    const response = await http()
      .post('/v1/orders')
      .auth(key.keyId, key.secret)
      .send({ amount: 49950, receipt: 'INV-42', ...body });
    expect(response.status).toBe(201);
    return response.body.id as string;
  }

  // Every checkout call below is made with no credentials at all.
  const session = (orderId: string) => http().get(`/v1/checkout/orders/${orderId}`);
  const pay = (orderId: string, method = 'upi') =>
    http().post(`/v1/checkout/orders/${orderId}/payments`).send({ method });
  const submitUtr = (orderId: string, paymentId: string, utr: string) =>
    http().post(`/v1/checkout/orders/${orderId}/payments/${paymentId}/utr`).send({ utr });
  const simulate = (orderId: string, paymentId: string, outcome: string) =>
    http().post(`/v1/checkout/orders/${orderId}/payments/${paymentId}/simulate`).send({ outcome });

  async function addUpiAccount() {
    await http()
      .post('/v1/receiving-accounts')
      .set('authorization', `Bearer ${merchant.token}`)
      .send({ type: 'upi', payee_name: 'Asha Textiles', vpa: 'ashatextiles@okhdfcbank' })
      .expect(201);
  }

  beforeAll(async () => {
    app = await createTestApp();
  });

  beforeEach(async () => {
    await resetRateLimits(app);
    merchant = await signUpMerchant(app);
    testKey = await createApiKey(app, merchant, 'test');
    liveKey = await createApiKey(app, merchant, 'live');
  });

  afterAll(async () => {
    await deleteTestMerchants(app);
    await app.close();
  });

  describe('opening a payment link', () => {
    it('shows what the customer needs and nothing else', async () => {
      const orderId = await createOrder(testKey, {
        callback_url: 'https://shop.example/thanks',
        notes: { internal: 'do not show' },
      });

      const response = await session(orderId).expect(200);

      expect(response.body).toEqual({
        order: {
          id: orderId,
          amount: 49950,
          currency: 'INR',
          receipt: 'INV-42',
          status: 'created',
          expires_at: expect.any(String),
          callback_url: 'https://shop.example/thanks',
        },
        merchant: { name: 'Test Shop' },
        mode: 'test',
        methods: ['upi', 'bank_transfer'],
        payment: null,
      });
      const text = JSON.stringify(response.body);
      expect(text).not.toContain('do not show');
      expect(text).not.toContain(merchant.id);
      expect(text).not.toContain(merchant.email);
    });

    it.each(['order_0000000000000000', 'nonsense', 'pay_0000000000000000'])(
      'answers an unknown link %s with 404',
      async (orderId) => {
        const response = await session(orderId).expect(404);
        expect(response.body.error.code).toBe('NOT_FOUND_ERROR');
      },
    );

    it('offers a live order only the methods the merchant can be paid by', async () => {
      const orderId = await createOrder(liveKey);
      expect((await session(orderId).expect(200)).body.methods).toEqual([]);

      await addUpiAccount();
      const response = await session(orderId).expect(200);
      expect(response.body).toMatchObject({ mode: 'live', methods: ['upi'] });
    });

    it('can be called from a page on another website', async () => {
      const orderId = await createOrder();
      const response = await session(orderId).set('origin', 'https://shop.example').expect(200);
      expect(response.headers['access-control-allow-origin']).toBe('*');

      const preflight = await http()
        .options(`/v1/checkout/orders/${orderId}/payments`)
        .set('origin', 'https://shop.example')
        .set('access-control-request-method', 'POST')
        .expect(204);
      expect(preflight.headers['access-control-allow-headers']).toBe('content-type');
    });

    it('does not open the rest of the API to other websites', async () => {
      const response = await http().get('/v1/orders').set('origin', 'https://evil.example');
      expect(response.headers['access-control-allow-origin']).toBeUndefined();
    });
  });

  describe('paying', () => {
    it('returns live payment instructions pointing at the merchant’s own UPI id', async () => {
      await addUpiAccount();
      const orderId = await createOrder(liveKey);

      const response = await pay(orderId).expect(200);

      expect(response.body.order.status).toBe('attempted');
      expect(response.body.payment).toMatchObject({
        id: expect.stringMatching(/^pay_/),
        method: 'upi',
        status: 'created',
        instructions: {
          type: 'upi_payment',
          payee_vpa: 'ashatextiles@okhdfcbank',
          sandbox: false,
          qr_image: expect.stringMatching(/^data:image\/svg\+xml;base64,/),
        },
      });
      expect(response.body.payment.instructions.upi_link).toContain('am=499.50');
    });

    it('keeps the same payment when the page is reloaded', async () => {
      const orderId = await createOrder();
      const first = await pay(orderId).expect(200);
      const again = await pay(orderId).expect(200);
      const reopened = await session(orderId).expect(200);

      expect(again.body.payment.id).toBe(first.body.payment.id);
      expect(reopened.body.payment.id).toBe(first.body.payment.id);
      expect(await prisma().payment.count({ where: { orderId } })).toBe(1);
    });

    it('keeps one payment per method when the customer switches between them', async () => {
      const orderId = await createOrder();
      const upi = await pay(orderId, 'upi').expect(200);
      const bank = await pay(orderId, 'bank_transfer').expect(200);
      const backToUpi = await pay(orderId, 'upi').expect(200);

      expect(bank.body.payment.id).not.toBe(upi.body.payment.id);
      expect(bank.body.payment.instructions.type).toBe('bank_transfer');
      expect(backToUpi.body.payment.id).toBe(upi.body.payment.id);
      expect(await prisma().payment.count({ where: { orderId } })).toBe(2);
    });

    it('follows the attempt the page is showing, not merely the newest one', async () => {
      const orderId = await createOrder();
      const upi = (await pay(orderId, 'upi').expect(200)).body.payment.id;
      const bank = (await pay(orderId, 'bank_transfer').expect(200)).body.payment.id;
      const watch = (paymentId: string) =>
        http().get(`/v1/checkout/orders/${orderId}?payment_id=${paymentId}`).expect(200);

      expect((await session(orderId).expect(200)).body.payment.id).toBe(bank);
      expect((await watch(upi)).body.payment.id).toBe(upi);

      // Another order's payment id is ignored rather than revealed.
      const other = (await pay(await createOrder()).expect(200)).body.payment.id;
      expect((await watch(other)).body.payment.id).toBe(bank);

      // Once any attempt is captured, that is what every viewer sees.
      await simulate(orderId, bank, 'success').expect(200);
      expect((await watch(upi)).body.payment).toMatchObject({ id: bank, status: 'captured' });
    });

    it('refuses a live method the merchant has not set up', async () => {
      await addUpiAccount();
      const orderId = await createOrder(liveKey);
      await pay(orderId, 'bank_transfer').expect(400);
    });

    it('takes the customer’s reference and waits for the merchant', async () => {
      const orderId = await createOrder();
      const started = await pay(orderId).expect(200);

      const response = await submitUtr(orderId, started.body.payment.id, '412345678901').expect(
        200,
      );

      expect(response.body.order.status).toBe('attempted');
      expect(response.body.payment).toMatchObject({
        status: 'pending_verification',
        utr: '412345678901',
        instructions: null,
      });
    });

    it('shows the order as paid once the merchant confirms', async () => {
      const orderId = await createOrder();
      const started = await pay(orderId).expect(200);
      await submitUtr(orderId, started.body.payment.id, '412345678901').expect(200);

      await http()
        .post(`/v1/payments/${started.body.payment.id}/confirm`)
        .auth(testKey.keyId, testKey.secret)
        .send({})
        .expect(200);

      const response = await session(orderId).expect(200);
      expect(response.body.order.status).toBe('paid');
      expect(response.body.payment).toMatchObject({ status: 'captured', instructions: null });
    });

    it('shows the captured payment even if a newer attempt exists', async () => {
      const orderId = await createOrder();
      const upi = await pay(orderId, 'upi').expect(200);
      await pay(orderId, 'bank_transfer').expect(200);
      await simulate(orderId, upi.body.payment.id, 'success').expect(200);

      const response = await session(orderId).expect(200);
      expect(response.body.payment).toMatchObject({ id: upi.body.payment.id, status: 'captured' });
    });

    it('refuses to start a payment on a paid or expired order', async () => {
      const paid = await createOrder();
      const started = await pay(paid).expect(200);
      await simulate(paid, started.body.payment.id, 'success').expect(200);
      await pay(paid, 'bank_transfer').expect(409);

      const expired = await createOrder();
      await prisma().order.update({
        where: { id: expired },
        data: { expiresAt: new Date(Date.now() - 1000) },
      });
      expect((await session(expired).expect(200)).body.order.status).toBe('expired');
      await pay(expired).expect(409);
    });

    it('does not let one order’s link act on another order’s payment', async () => {
      const mine = await createOrder();
      const theirs = await createOrder();
      const theirPayment = (await pay(theirs).expect(200)).body.payment.id;

      await submitUtr(mine, theirPayment, '412345678901').expect(404);
      await simulate(mine, theirPayment, 'success').expect(404);

      const row = await prisma().payment.findUniqueOrThrow({ where: { id: theirPayment } });
      expect(row.status).toBe('created');
    });

    it.each([[{ method: 'cash' }], [{}], [{ method: 'upi', amount: 1 }]])(
      'rejects the body %j',
      async (body) => {
        const orderId = await createOrder();
        await http().post(`/v1/checkout/orders/${orderId}/payments`).send(body).expect(400);
      },
    );
  });

  describe('the test-mode simulator', () => {
    it('completes a test payment from the checkout page', async () => {
      const orderId = await createOrder();
      const started = await pay(orderId).expect(200);
      const response = await simulate(orderId, started.body.payment.id, 'success').expect(200);
      expect(response.body.order.status).toBe('paid');
      expect(response.body.payment.status).toBe('captured');
    });

    it('can fail a test payment, after which the customer can try again', async () => {
      const orderId = await createOrder();
      const started = await pay(orderId).expect(200);
      const failed = await simulate(orderId, started.body.payment.id, 'failure').expect(200);
      expect(failed.body.payment).toMatchObject({
        status: 'failed',
        failure_reason: 'Simulated payment failure',
      });

      const retry = await pay(orderId).expect(200);
      expect(retry.body.payment.id).not.toBe(started.body.payment.id);
      expect(retry.body.payment.status).toBe('created');
    });

    it('does not exist for live orders', async () => {
      await addUpiAccount();
      const orderId = await createOrder(liveKey);
      const started = await pay(orderId).expect(200);

      await simulate(orderId, started.body.payment.id, 'success').expect(404);

      expect((await session(orderId).expect(200)).body.order.status).toBe('attempted');
    });
  });

  describe('abuse limits', () => {
    it('slows down someone guessing reference numbers', async () => {
      const orderId = await createOrder();
      const paymentId = (await pay(orderId).expect(200)).body.payment.id;
      for (let attempt = 0; attempt < 10; attempt++) {
        await submitUtr(orderId, paymentId, `41234567890${attempt}`).expect(200);
      }
      const blocked = await submitUtr(orderId, paymentId, '412345678999').expect(429);
      expect(blocked.body.error.code).toBe('RATE_LIMIT_ERROR');
    });
  });

  describe('orders with a return address', () => {
    it.each([
      'not a url',
      'ftp://shop.example/x',
      'javascript:alert(1)',
      'https://u:p@shop.example',
    ])('rejects the callback_url %j', async (callback_url) => {
      const response = await http()
        .post('/v1/orders')
        .auth(testKey.keyId, testKey.secret)
        .send({ amount: 500, callback_url })
        .expect(400);
      expect(response.body.error.field).toBe('callback_url');
    });
  });
});
