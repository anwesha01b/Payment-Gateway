import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { PrismaService } from '../src/infra/prisma/prisma.service.js';
import { WebhookDeliveryService } from '../src/modules/webhooks/webhook-delivery.service.js';
import { WebhookDispatcherService } from '../src/modules/webhooks/webhook-dispatcher.service.js';
import { verifyWebhookSignature } from '../src/modules/webhooks/webhook-signature.js';
import {
  createApiKey,
  createTestApp,
  deleteTestMerchants,
  resetRateLimits,
  signUpMerchant,
  startPayment,
  type TestApiKey,
  type TestMerchant,
} from './support/test-app.js';
import { WebhookReceiver } from './support/webhook-receiver.js';

interface Delivery {
  id: string;
  event_id: string;
  event_type: string;
  status: string;
  attempts: number;
  last_response_code: number | null;
  last_error: string | null;
  next_attempt_at: string | null;
}

describe('Webhooks (e2e)', () => {
  let app: NestExpressApplication;
  let receiver: WebhookReceiver;
  let merchant: TestMerchant;
  let key: TestApiKey;
  const http = () => request(app.getHttpServer());
  const as = (m: TestMerchant) => ({ authorization: `Bearer ${m.token}` });

  async function addEndpoint(body: object = {}, owner = merchant) {
    const response = await http()
      .post('/v1/webhook-endpoints')
      .set(as(owner))
      .send({ url: receiver.url, ...body });
    expect(response.status).toBe(201);
    return response.body as { id: string; secret: string; events: string[] };
  }

  /** Completes a test payment, which records payment.captured and order.paid. */
  async function capturePayment(as = key) {
    const payment = await startPayment(app, as);
    await http()
      .post(`/v1/payments/${payment.id}/simulate`)
      .auth(as.keyId, as.secret)
      .send({ outcome: 'success' })
      .expect(200);
    return payment;
  }

  /** One pass of the two background jobs, run by hand. */
  async function runWebhookJobs() {
    await app.get(WebhookDispatcherService).runOnce();
    await app.get(WebhookDeliveryService).runOnce();
  }

  async function deliveriesOf(endpointId: string, owner = merchant): Promise<Delivery[]> {
    const response = await http()
      .get(`/v1/webhook-endpoints/${endpointId}/deliveries`)
      .set(as(owner))
      .expect(200);
    return response.body.items;
  }

  beforeAll(async () => {
    app = await createTestApp();
    receiver = await WebhookReceiver.start();
  });

  beforeEach(async () => {
    await resetRateLimits(app);
    // Leftovers from earlier tests would otherwise be delivered during this one.
    await deleteTestMerchants(app);
    receiver.reset();
    merchant = await signUpMerchant(app);
    key = await createApiKey(app, merchant);
  });

  afterAll(async () => {
    await deleteTestMerchants(app);
    await receiver.stop();
    await app.close();
  });

  describe('managing endpoints', () => {
    it('creates an endpoint for all events and shows the signing secret once', async () => {
      const endpoint = await addEndpoint();
      expect(endpoint).toEqual({
        id: expect.stringMatching(/^whe_[0-9A-Za-z]{16}$/),
        mode: 'test',
        url: receiver.url,
        events: ['*'],
        enabled: true,
        created_at: expect.any(String),
        secret: expect.stringMatching(/^whsec_[0-9A-Za-z]{32}$/),
      });

      const list = await http().get('/v1/webhook-endpoints').set(as(merchant)).expect(200);
      expect(list.body.items).toHaveLength(1);
      expect(JSON.stringify(list.body)).not.toContain(endpoint.secret);

      const row = await app
        .get(PrismaService)
        .webhookEndpoint.findUniqueOrThrow({ where: { id: endpoint.id } });
      expect(row.secretEncrypted).toMatch(/^v1\./);
      expect(row.secretEncrypted).not.toContain(endpoint.secret);
    });

    it.each([
      [{ url: 'not a url' }, 'url'],
      [{ url: 'ftp://example.com/hook' }, 'url'],
      [{ url: 'https://user:pass@example.com/hook' }, 'url'],
      [{ url: 'http://example.com/hook', mode: 'live' }, 'url'],
      [{ events: ['payment.captured', 'payment.exploded'] }, 'events.1'],
      [{ events: [] }, 'events'],
      [{ mode: 'staging' }, 'mode'],
    ])('rejects %j', async (body, field) => {
      const response = await http()
        .post('/v1/webhook-endpoints')
        .set(as(merchant))
        .send({ url: receiver.url, ...body })
        .expect(400);
      expect(response.body.error.field).toBe(field);
    });

    it('accepts an https URL for live mode', async () => {
      const endpoint = await addEndpoint({ url: 'https://example.com/hooks', mode: 'live' });
      expect(endpoint).toMatchObject({ mode: 'live', url: 'https://example.com/hooks' });
    });

    it('updates and deletes an endpoint', async () => {
      const endpoint = await addEndpoint();
      const updated = await http()
        .patch(`/v1/webhook-endpoints/${endpoint.id}`)
        .set(as(merchant))
        .send({ events: ['order.paid', 'order.paid'], enabled: false })
        .expect(200);
      expect(updated.body).toMatchObject({ events: ['order.paid'], enabled: false });

      await http()
        .patch(`/v1/webhook-endpoints/${endpoint.id}`)
        .set(as(merchant))
        .send({})
        .expect(400);
      await http().delete(`/v1/webhook-endpoints/${endpoint.id}`).set(as(merchant)).expect(204);
      await http().delete(`/v1/webhook-endpoints/${endpoint.id}`).set(as(merchant)).expect(404);
    });

    it('caps endpoints at 5 per mode', async () => {
      for (let i = 0; i < 5; i++) {
        await addEndpoint();
      }
      await http()
        .post('/v1/webhook-endpoints')
        .set(as(merchant))
        .send({ url: receiver.url })
        .expect(409);
    });

    it('keeps each merchant’s endpoints and delivery logs private', async () => {
      const endpoint = await addEndpoint();
      await capturePayment();
      await runWebhookJobs();
      const [delivery] = await deliveriesOf(endpoint.id);
      const other = await signUpMerchant(app);

      const list = await http().get('/v1/webhook-endpoints').set(as(other)).expect(200);
      expect(list.body.items).toEqual([]);
      const path = `/v1/webhook-endpoints/${endpoint.id}`;
      await http().patch(path).set(as(other)).send({ enabled: false }).expect(404);
      await http().delete(path).set(as(other)).expect(404);
      await http().get(`${path}/deliveries`).set(as(other)).expect(404);
      await http().post(`/v1/webhook-deliveries/${delivery!.id}/retry`).set(as(other)).expect(404);
      await http().get('/v1/webhook-endpoints').expect(401);
    });
  });

  describe('delivery', () => {
    it('sends each event, signed, to the merchant’s endpoint', async () => {
      const endpoint = await addEndpoint();
      const payment = await capturePayment();

      await runWebhookJobs();

      expect(receiver.types().sort()).toEqual(['order.paid', 'payment.captured']);
      const webhook = receiver.received.find((w) => w.body.type === 'payment.captured')!;
      expect(webhook.body).toEqual({
        id: expect.stringMatching(/^evt_/),
        type: 'payment.captured',
        mode: 'test',
        created_at: expect.any(String),
        data: expect.objectContaining({ id: payment.id, status: 'captured', amount: 49950 }),
      });
      expect(webhook.headers).toMatchObject({
        'content-type': 'application/json',
        'paygate-event-id': webhook.body.id,
        'paygate-event-type': 'payment.captured',
        'paygate-delivery-id': expect.stringMatching(/^whd_/),
      });

      // The merchant verifies with the secret shown at creation and the raw body.
      const signature = webhook.headers['paygate-signature'] as string;
      expect(verifyWebhookSignature(endpoint.secret, webhook.rawBody, signature)).toBe(true);
      expect(verifyWebhookSignature('whsec_wrong', webhook.rawBody, signature)).toBe(false);

      const deliveries = await deliveriesOf(endpoint.id);
      expect(deliveries).toHaveLength(2);
      expect(deliveries[0]).toMatchObject({
        status: 'succeeded',
        attempts: 1,
        last_response_code: 200,
        last_error: null,
        next_attempt_at: null,
      });
    });

    it('sends an event once, however often the jobs run', async () => {
      await addEndpoint();
      await capturePayment();
      await runWebhookJobs();
      await runWebhookJobs();
      await runWebhookJobs();
      expect(receiver.received).toHaveLength(2);
    });

    it('sends only the event types an endpoint subscribes to', async () => {
      await addEndpoint({ events: ['order.paid'] });
      await capturePayment();
      await runWebhookJobs();
      expect(receiver.types()).toEqual(['order.paid']);
    });

    it('sends to every matching endpoint', async () => {
      const first = await addEndpoint();
      const second = await addEndpoint({ events: ['payment.captured'] });
      await capturePayment();
      await runWebhookJobs();
      expect(receiver.received).toHaveLength(3);
      expect(await deliveriesOf(first.id)).toHaveLength(2);
      expect(await deliveriesOf(second.id)).toHaveLength(1);
    });

    it('sends nothing to a disabled endpoint, another mode, or another merchant', async () => {
      const disabled = await addEndpoint();
      await http()
        .patch(`/v1/webhook-endpoints/${disabled.id}`)
        .set(as(merchant))
        .send({ enabled: false })
        .expect(200);
      const live = await addEndpoint({ url: 'https://example.com/hooks', mode: 'live' });
      const other = await signUpMerchant(app);
      const theirs = await addEndpoint({}, other);

      await capturePayment();
      await runWebhookJobs();

      expect(receiver.received).toHaveLength(0);
      expect(await deliveriesOf(disabled.id)).toEqual([]);
      expect(await deliveriesOf(live.id)).toEqual([]);
      expect(await deliveriesOf(theirs.id, other)).toEqual([]);
    });
  });

  describe('when the merchant’s server fails', () => {
    it('keeps the delivery pending and schedules a retry a minute later', async () => {
      const endpoint = await addEndpoint({ events: ['payment.captured'] });
      receiver.respondWith = 500;
      await capturePayment();

      await runWebhookJobs();

      const [delivery] = await deliveriesOf(endpoint.id);
      expect(delivery).toMatchObject({
        status: 'pending',
        attempts: 1,
        last_response_code: 500,
        last_error: 'The endpoint answered with status 500',
      });
      const wait = new Date(delivery!.next_attempt_at!).getTime() - Date.now();
      expect(wait).toBeGreaterThan(50_000);
      expect(wait).toBeLessThan(70_000);

      // Not due yet, so running the job again sends nothing.
      await runWebhookJobs();
      expect(receiver.received).toHaveLength(1);
    });

    it('retries with the same event id, and succeeds once the server recovers', async () => {
      const endpoint = await addEndpoint({ events: ['payment.captured'] });
      receiver.respondWith = 503;
      await capturePayment();
      await runWebhookJobs();
      const [failed] = await deliveriesOf(endpoint.id);

      receiver.respondWith = 200;
      const retried = await http()
        .post(`/v1/webhook-deliveries/${failed!.id}/retry`)
        .set(as(merchant))
        .expect(200);
      expect(retried.body.status).toBe('pending');
      await runWebhookJobs();

      const [delivery] = await deliveriesOf(endpoint.id);
      expect(delivery).toMatchObject({ status: 'succeeded', attempts: 2, last_error: null });
      expect(receiver.received).toHaveLength(2);
      const [first, second] = receiver.received;
      expect(second!.headers['paygate-event-id']).toBe(first!.headers['paygate-event-id']);
      expect(second!.rawBody).toBe(first!.rawBody);
    });

    it('gives up after the eighth failed attempt', async () => {
      const endpoint = await addEndpoint({ events: ['payment.captured'] });
      receiver.respondWith = 500;
      await capturePayment();
      await app.get(WebhookDispatcherService).runOnce();
      // Fast-forward: seven attempts have already failed and the eighth is due.
      await app.get(PrismaService).webhookDelivery.updateMany({
        where: { endpointId: endpoint.id },
        data: { attempts: 7 },
      });

      await app.get(WebhookDeliveryService).runOnce();

      const [delivery] = await deliveriesOf(endpoint.id);
      expect(delivery).toMatchObject({ status: 'failed', attempts: 8, next_attempt_at: null });
      await runWebhookJobs();
      expect(receiver.received).toHaveLength(1);
    });

    it('records the reason when the server cannot be reached at all', async () => {
      const endpoint = await addEndpoint({
        url: 'http://127.0.0.1:1/unreachable',
        events: ['payment.captured'],
      });
      await capturePayment();
      await runWebhookJobs();

      const [delivery] = await deliveriesOf(endpoint.id);
      expect(delivery).toMatchObject({ status: 'pending', attempts: 1, last_response_code: null });
      expect(delivery!.last_error).toEqual(expect.any(String));
    });

    it('does not let a failing webhook affect the payment', async () => {
      await addEndpoint();
      receiver.respondWith = 500;
      const payment = await capturePayment();
      await runWebhookJobs();

      const fetched = await http()
        .get(`/v1/payments/${payment.id}`)
        .auth(key.keyId, key.secret)
        .expect(200);
      expect(fetched.body.status).toBe('captured');
    });
  });

  describe('GET /v1/events', () => {
    it('lists the merchant’s events newest first, with or without an endpoint', async () => {
      const payment = await capturePayment();
      const get = (path: string, as = key) => http().get(`/v1${path}`).auth(as.keyId, as.secret);

      const all = await get('/events').expect(200);
      expect(all.body.items.map((e: { type: string }) => e.type).sort()).toEqual([
        'order.paid',
        'payment.captured',
      ]);
      const captured = await get('/events?type=payment.captured').expect(200);
      expect(captured.body.items).toHaveLength(1);
      expect(captured.body.items[0].data).toMatchObject({ id: payment.id });

      const one = await get(`/events/${captured.body.items[0].id}`).expect(200);
      expect(one.body).toEqual(captured.body.items[0]);
      await get('/events?type=nope').expect(400);

      const otherKey = await createApiKey(app, await signUpMerchant(app));
      expect((await get('/events', otherKey).expect(200)).body.items).toEqual([]);
      await get(`/events/${one.body.id}`, otherKey).expect(404);
    });
  });
});
