import type { AddressInfo } from 'node:net';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { PayGate, PayGateApiError, PayGateSignatureError } from '@paygate/node';
import request from 'supertest';
import { WebhookDeliveryService } from '../src/modules/webhooks/webhook-delivery.service.js';
import { WebhookDispatcherService } from '../src/modules/webhooks/webhook-dispatcher.service.js';
import {
  createApiKey,
  createTestApp,
  deleteTestMerchants,
  resetRateLimits,
  signUpMerchant,
  type TestMerchant,
} from './support/test-app.js';
import { WebhookReceiver } from './support/webhook-receiver.js';

// Runs the published SDK against the real API over HTTP, so a change to either
// that breaks the other fails here.
describe('Node SDK against the API (e2e)', () => {
  let app: NestExpressApplication;
  let baseUrl: string;
  let merchant: TestMerchant;
  let paygate: PayGate;

  beforeAll(async () => {
    app = await createTestApp();
    await app.listen(0, '127.0.0.1');
    baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  });

  beforeEach(async () => {
    await resetRateLimits(app);
    await deleteTestMerchants(app);
    merchant = await signUpMerchant(app);
    const key = await createApiKey(app, merchant);
    paygate = new PayGate({ keyId: key.keyId, keySecret: key.secret, baseUrl, maxRetries: 0 });
  });

  afterAll(async () => {
    await deleteTestMerchants(app);
    await app.close();
  });

  it('checks the key', async () => {
    expect(paygate.mode).toBe('test');
    expect(await paygate.account.get()).toEqual({
      merchant_id: merchant.id,
      name: 'Test Shop',
      mode: 'test',
    });
  });

  it('takes a payment from order to captured', async () => {
    const order = await paygate.orders.create({
      amount: 49950,
      receipt: 'INV-42',
      callback_url: 'https://shop.example/thanks',
      notes: { customer: 'Ravi' },
    });
    expect(order).toMatchObject({ amount: 49950, status: 'created', receipt: 'INV-42' });

    const payment = await paygate.payments.create(order.id, { method: 'upi' });
    expect(payment.instructions).toMatchObject({ type: 'upi_payment', sandbox: true });
    if (payment.instructions?.type !== 'upi_payment') {
      throw new Error('expected UPI instructions');
    }
    expect(payment.instructions.upi_link).toContain('am=499.50');

    const claimed = await paygate.payments.submitUtr(payment.id, '412345678901');
    expect(claimed.status).toBe('pending_verification');

    const captured = await paygate.payments.confirm(payment.id);
    expect(captured).toMatchObject({ status: 'captured', utr: '412345678901' });
    expect((await paygate.orders.get(order.id)).status).toBe('paid');
    expect((await paygate.payments.get(payment.id)).instructions).toBeNull();
  });

  it('simulates, rejects, refunds and matches a statement', async () => {
    const pay = async (amount: number) => {
      const order = await paygate.orders.create({ amount });
      return paygate.payments.create(order.id, { method: 'bank_transfer' });
    };

    const simulated = await paygate.payments.simulate((await pay(10_000)).id, 'success');
    expect(simulated.status).toBe('captured');

    const rejected = await paygate.payments.reject((await pay(20_000)).id, { reason: 'Not found' });
    expect(rejected).toMatchObject({ status: 'failed', failure_reason: 'Not found' });

    const refund = await paygate.refunds.create(simulated.id, { amount: 4_000 });
    expect(refund.status).toBe('pending');
    expect((await paygate.refunds.markProcessed(refund.id, '512345678901')).status).toBe(
      'processed',
    );
    const second = await paygate.refunds.create(simulated.id);
    expect(second.amount).toBe(6_000);
    expect((await paygate.refunds.cancel(second.id)).status).toBe('failed');
    expect((await paygate.refunds.get(refund.id)).utr).toBe('512345678901');
    expect((await paygate.refunds.list({ payment_id: simulated.id })).items).toHaveLength(2);

    const waiting = await pay(30_000);
    const matched = await paygate.reconciliation.match([
      { amount: 30_000, description: `NEFT-RAVI-${waiting.instructions?.reference}` },
      { amount: 999, description: 'Salary' },
    ]);
    expect(matched.summary).toMatchObject({ matched: 1, unmatched: 1 });
    expect(matched.results[0]?.payment_id).toBe(waiting.id);
  });

  it('pages through lists and filters them', async () => {
    const ids: string[] = [];
    for (let i = 1; i <= 3; i++) {
      ids.unshift((await paygate.orders.create({ amount: 100 * i, receipt: `R-${i}` })).id);
    }

    const first = await paygate.orders.list({ limit: 2 });
    expect(first.items.map((order) => order.id)).toEqual(ids.slice(0, 2));
    expect(first.has_more).toBe(true);

    const rest = await paygate.orders.list({ limit: 2, starting_after: ids[1] });
    expect(rest.items.map((order) => order.id)).toEqual(ids.slice(2));
    expect(rest.has_more).toBe(false);

    expect((await paygate.orders.list({ receipt: 'R-2' })).items).toHaveLength(1);
    expect((await paygate.payments.list({ status: 'captured' })).items).toEqual([]);
  });

  it('does not repeat a write retried with the same idempotency key', async () => {
    const options = { idempotencyKey: 'cart-7' };
    const first = await paygate.orders.create({ amount: 500 }, options);
    const again = await paygate.orders.create({ amount: 500 }, options);
    expect(again.id).toBe(first.id);
    expect((await paygate.orders.list()).items).toHaveLength(1);
  });

  it('raises typed errors that carry the API’s code, field and request id', async () => {
    const invalid = await paygate.orders.create({ amount: 1.5 }).catch((error) => error);
    expect(invalid).toBeInstanceOf(PayGateApiError);
    expect(invalid).toMatchObject({ status: 400, code: 'BAD_REQUEST_ERROR', field: 'amount' });
    expect(invalid.requestId).toMatch(/^[0-9a-f-]{36}$/);

    await expect(paygate.orders.get('order_0000000000000000')).rejects.toMatchObject({
      status: 404,
      code: 'NOT_FOUND_ERROR',
    });

    const wrongSecret = new PayGate({
      keyId: 'pg_test_0000000000000000',
      keySecret: 'nope',
      baseUrl,
      maxRetries: 0,
    });
    await expect(wrongSecret.account.get()).rejects.toMatchObject({
      status: 401,
      code: 'AUTHENTICATION_ERROR',
    });
  });

  it('lists events and verifies the webhooks the server sends', async () => {
    const receiver = await WebhookReceiver.start();
    try {
      const endpoint = await request(app.getHttpServer())
        .post('/v1/webhook-endpoints')
        .set('authorization', `Bearer ${merchant.token}`)
        .send({ url: receiver.url })
        .expect(201);
      const secret: string = endpoint.body.secret;

      const order = await paygate.orders.create({ amount: 12_300 });
      const payment = await paygate.payments.create(order.id, { method: 'upi' });
      await paygate.payments.simulate(payment.id, 'success');
      await app.get(WebhookDispatcherService).runOnce();
      await app.get(WebhookDeliveryService).runOnce();

      const events = await paygate.events.list({ type: 'payment.captured' });
      expect(events.items).toHaveLength(1);
      expect(await paygate.events.get(events.items[0]!.id)).toEqual(events.items[0]);

      const webhook = receiver.received.find((w) => w.body.type === 'payment.captured')!;
      const signature = webhook.headers['paygate-signature'];

      // What a merchant's webhook handler does with the raw body and header.
      const event = PayGate.webhooks.constructEvent<{ id: string }>(
        webhook.rawBody,
        signature,
        secret,
      );
      expect(event).toMatchObject({
        id: events.items[0]!.id,
        type: 'payment.captured',
        mode: 'test',
      });
      expect(event.data.id).toBe(payment.id);

      expect(() =>
        PayGate.webhooks.constructEvent(webhook.rawBody, signature, 'whsec_wrong'),
      ).toThrow(PayGateSignatureError);
      expect(() =>
        PayGate.webhooks.constructEvent(`${webhook.rawBody} `, signature, secret),
      ).toThrow(PayGateSignatureError);
    } finally {
      await receiver.stop();
    }
  });
});
