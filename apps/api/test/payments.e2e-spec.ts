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

describe('Payments (e2e)', () => {
  let app: NestExpressApplication;
  let merchant: TestMerchant;
  let testKey: TestApiKey;
  let liveKey: TestApiKey;
  const http = () => request(app.getHttpServer());
  const prisma = () => app.get(PrismaService);

  async function createOrder(key: TestApiKey, body: object = { amount: 49950 }) {
    const response = await http().post('/v1/orders').auth(key.keyId, key.secret).send(body);
    expect(response.status).toBe(201);
    return response.body as { id: string; expires_at: string };
  }

  const startPayment = (key: TestApiKey, orderId: string, method = 'upi') =>
    http().post(`/v1/orders/${orderId}/payments`).auth(key.keyId, key.secret).send({ method });

  async function addReceivingAccount(body: object, owner = merchant) {
    const response = await http()
      .post('/v1/receiving-accounts')
      .set('authorization', `Bearer ${owner.token}`)
      .send(body);
    expect(response.status).toBe(201);
    return response.body as { id: string };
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

  describe('live mode: the customer pays the merchant directly', () => {
    it('returns a UPI link and QR code that pay the merchant’s own UPI id', async () => {
      const account = await addReceivingAccount({
        type: 'upi',
        payee_name: 'Asha Textiles',
        vpa: 'ashatextiles@okhdfcbank',
      });
      const order = await createOrder(liveKey, { amount: 49950, receipt: 'INV-42' });

      const response = await startPayment(liveKey, order.id).expect(201);

      expect(response.body).toMatchObject({
        id: expect.stringMatching(/^pay_[0-9A-Za-z]{16}$/),
        order_id: order.id,
        amount: 49950,
        amount_refunded: 0,
        currency: 'INR',
        method: 'upi',
        status: 'created',
        utr: null,
        captured_at: null,
      });
      const reference = response.body.id.replace('pay_', '');
      expect(response.body.instructions).toEqual({
        type: 'upi_payment',
        payee_name: 'Asha Textiles',
        payee_vpa: 'ashatextiles@okhdfcbank',
        reference,
        expires_at: order.expires_at,
        sandbox: false,
        upi_link: `upi://pay?pa=ashatextiles@okhdfcbank&pn=Asha%20Textiles&am=499.50&cu=INR&tr=${reference}&tn=Order%20INV-42`,
        qr_image: expect.stringMatching(/^data:image\/svg\+xml;base64,[A-Za-z0-9+/=]+$/),
      });

      const svg = Buffer.from(response.body.instructions.qr_image.split(',')[1], 'base64');
      expect(svg.toString()).toContain('<svg');

      const row = await prisma().payment.findUniqueOrThrow({ where: { id: response.body.id } });
      expect(row.receivingAccountId).toBe(account.id);
    });

    it('returns the full bank details for a bank transfer', async () => {
      await addReceivingAccount({
        type: 'bank_account',
        payee_name: 'Asha Textiles Pvt Ltd',
        account_number: '50100123456789',
        ifsc: 'HDFC0001234',
      });
      const order = await createOrder(liveKey);

      const response = await startPayment(liveKey, order.id, 'bank_transfer').expect(201);

      expect(response.body.instructions).toEqual({
        type: 'bank_transfer',
        payee_name: 'Asha Textiles Pvt Ltd',
        account_number: '50100123456789',
        ifsc: 'HDFC0001234',
        reference: response.body.id.replace('pay_', ''),
        expires_at: order.expires_at,
        sandbox: false,
      });
    });

    it('pays into the default account when there are several', async () => {
      await addReceivingAccount({ type: 'upi', payee_name: 'Old', vpa: 'old@ybl' });
      await addReceivingAccount({
        type: 'upi',
        payee_name: 'Current',
        vpa: 'current@ybl',
        make_default: true,
      });
      const order = await createOrder(liveKey);
      const response = await startPayment(liveKey, order.id).expect(201);
      expect(response.body.instructions.payee_vpa).toBe('current@ybl');
    });

    it('refuses to start a live payment until a matching receiving account exists', async () => {
      await addReceivingAccount({ type: 'upi', payee_name: 'Asha', vpa: 'asha@ybl' });
      const order = await createOrder(liveKey);

      const response = await startPayment(liveKey, order.id, 'bank_transfer').expect(400);

      expect(response.body.error).toMatchObject({ code: 'BAD_REQUEST_ERROR', field: 'method' });
      expect(response.body.error.description).toContain('bank account');
      expect(await prisma().payment.count({ where: { orderId: order.id } })).toBe(0);
    });

    it('keeps pointing an open payment at its account after that account is removed', async () => {
      const account = await addReceivingAccount({
        type: 'upi',
        payee_name: 'Asha',
        vpa: 'asha@ybl',
      });
      const order = await createOrder(liveKey);
      const payment = await startPayment(liveKey, order.id).expect(201);

      await http()
        .delete(`/v1/receiving-accounts/${account.id}`)
        .set('authorization', `Bearer ${merchant.token}`)
        .expect(204);

      const fetched = await http()
        .get(`/v1/payments/${payment.body.id}`)
        .auth(liveKey.keyId, liveKey.secret)
        .expect(200);
      expect(fetched.body.instructions.payee_vpa).toBe('asha@ybl');
      // ...but no new payment can start, since nothing is left to pay into.
      await startPayment(liveKey, order.id).expect(400);
    });
  });

  describe('test mode: no setup and no real money', () => {
    it('uses the sandbox payee, never the merchant’s real account', async () => {
      await addReceivingAccount({ type: 'upi', payee_name: 'Asha', vpa: 'asha@ybl' });
      const order = await createOrder(testKey);

      const upi = await startPayment(testKey, order.id).expect(201);
      expect(upi.body.instructions).toMatchObject({
        sandbox: true,
        payee_vpa: 'sandbox@paygate',
        payee_name: 'PayGate Sandbox',
      });
      expect(upi.body.instructions.upi_link).toContain('pa=sandbox@paygate');
      expect(JSON.stringify(upi.body)).not.toContain('asha@ybl');

      const bank = await startPayment(testKey, order.id, 'bank_transfer').expect(201);
      expect(bank.body.instructions).toMatchObject({ sandbox: true, ifsc: 'PAYG0000001' });
    });
  });

  describe('order rules', () => {
    it('marks the order as attempted on its first payment', async () => {
      const order = await createOrder(testKey);
      await startPayment(testKey, order.id).expect(201);
      const fetched = await http()
        .get(`/v1/orders/${order.id}`)
        .auth(testKey.keyId, testKey.secret)
        .expect(200);
      expect(fetched.body.status).toBe('attempted');
    });

    it('refuses a payment for an expired order', async () => {
      const order = await createOrder(testKey);
      await prisma().order.update({
        where: { id: order.id },
        data: { expiresAt: new Date(Date.now() - 1000) },
      });
      const response = await startPayment(testKey, order.id).expect(409);
      expect(response.body.error.description).toContain('expired');
    });

    it('refuses a payment for an order that is already paid', async () => {
      const order = await createOrder(testKey);
      await prisma().order.update({ where: { id: order.id }, data: { status: 'paid' } });
      const response = await startPayment(testKey, order.id).expect(409);
      expect(response.body.error.description).toContain('already paid');
    });

    it('stops offering instructions once the order has expired', async () => {
      const order = await createOrder(testKey);
      const payment = await startPayment(testKey, order.id).expect(201);
      await prisma().order.update({
        where: { id: order.id },
        data: { expiresAt: new Date(Date.now() - 1000) },
      });
      const fetched = await http()
        .get(`/v1/payments/${payment.body.id}`)
        .auth(testKey.keyId, testKey.secret)
        .expect(200);
      expect(fetched.body.instructions).toBeNull();
    });

    it('caps the number of attempts per order', async () => {
      const order = await createOrder(testKey);
      for (let i = 0; i < 20; i++) {
        await startPayment(testKey, order.id, 'bank_transfer').expect(201);
      }
      await startPayment(testKey, order.id, 'bank_transfer').expect(409);
    });

    it.each([[{ method: 'test_card' }], [{ method: 'cash' }], [{}]])(
      'rejects the body %j',
      async (body) => {
        const order = await createOrder(testKey);
        const response = await http()
          .post(`/v1/orders/${order.id}/payments`)
          .auth(testKey.keyId, testKey.secret)
          .send(body)
          .expect(400);
        expect(response.body.error.field).toBe('method');
      },
    );

    it('returns the same payment when the request is retried with an Idempotency-Key', async () => {
      const order = await createOrder(testKey);
      const send = () => startPayment(testKey, order.id).set('idempotency-key', 'pay-once');
      const first = await send().expect(201);
      const second = await send().expect(201);
      expect(second.body.id).toBe(first.body.id);
      expect(await prisma().payment.count({ where: { orderId: order.id } })).toBe(1);
    });
  });

  describe('reading payments', () => {
    it('lists payments, optionally for one order', async () => {
      const orderA = await createOrder(testKey);
      const orderB = await createOrder(testKey);
      const a1 = await startPayment(testKey, orderA.id).expect(201);
      const b1 = await startPayment(testKey, orderB.id).expect(201);
      const a2 = await startPayment(testKey, orderA.id).expect(201);
      const get = (query = '') =>
        http().get(`/v1/payments${query}`).auth(testKey.keyId, testKey.secret).expect(200);

      const all = await get();
      expect(all.body.items.map((p: { id: string }) => p.id)).toEqual([
        a2.body.id,
        b1.body.id,
        a1.body.id,
      ]);
      // The list is a summary: payment instructions come from the single-payment endpoint.
      expect(all.body.items[0]).not.toHaveProperty('instructions');

      const forA = await get(`?order_id=${orderA.id}`);
      expect(forA.body.items.map((p: { id: string }) => p.id)).toEqual([a2.body.id, a1.body.id]);
      expect(forA.body.has_more).toBe(false);
    });

    it('hides payments and orders from other merchants and from the other mode', async () => {
      const order = await createOrder(testKey);
      const payment = await startPayment(testKey, order.id).expect(201);
      const otherKey = await createApiKey(app, await signUpMerchant(app));

      for (const outsider of [liveKey, otherKey]) {
        const auth = [outsider.keyId, outsider.secret] as const;
        await http()
          .get(`/v1/payments/${payment.body.id}`)
          .auth(...auth)
          .expect(404);
        await http()
          .post(`/v1/orders/${order.id}/payments`)
          .auth(...auth)
          .send({ method: 'upi' })
          .expect(404);
        const list = await http()
          .get('/v1/payments')
          .auth(...auth)
          .expect(200);
        expect(list.body.items).toEqual([]);
      }
    });

    it('requires an API key', async () => {
      await http().get('/v1/payments').expect(401);
      await http().post('/v1/orders/order_x/payments').send({ method: 'upi' }).expect(401);
    });
  });
});
