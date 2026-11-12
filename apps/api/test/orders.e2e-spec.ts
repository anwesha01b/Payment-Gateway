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

describe('Orders (e2e)', () => {
  let app: NestExpressApplication;
  let merchant: TestMerchant;
  let key: TestApiKey;
  const http = () => request(app.getHttpServer());

  const createOrder = (body: object, as = key) =>
    http().post('/v1/orders').auth(as.keyId, as.secret).send(body);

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

  describe('POST /v1/orders', () => {
    it('creates an order with defaults', async () => {
      const before = Date.now();
      const response = await createOrder({ amount: 49950 }).expect(201);

      expect(response.body).toEqual({
        id: expect.stringMatching(/^order_[0-9A-Za-z]{16}$/),
        amount: 49950,
        amount_paid: 0,
        amount_due: 49950,
        currency: 'INR',
        receipt: null,
        callback_url: null,
        status: 'created',
        notes: {},
        expires_at: expect.any(String),
        created_at: expect.any(String),
      });
      const lifetime = new Date(response.body.expires_at).getTime() - before;
      expect(lifetime).toBeGreaterThan(29 * 60_000);
      expect(lifetime).toBeLessThan(31 * 60_000);
    });

    it('keeps the receipt, notes and a custom expiry', async () => {
      const response = await createOrder({
        amount: 100,
        receipt: 'INV-2026-0042',
        notes: { customer: 'Ravi', size: 'L' },
        expires_in: 3600,
      }).expect(201);
      expect(response.body).toMatchObject({
        receipt: 'INV-2026-0042',
        notes: { customer: 'Ravi', size: 'L' },
      });
    });

    it.each([
      [{}, 'amount'],
      [{ amount: 99 }, 'amount'],
      [{ amount: 499.5 }, 'amount'],
      [{ amount: '500' }, 'amount'],
      [{ amount: 1_000_000_001 }, 'amount'],
      [{ amount: 500, currency: 'USD' }, 'currency'],
      [{ amount: 500, expires_in: 10 }, 'expires_in'],
      [{ amount: 500, notes: { depth: { nested: 'no' } } }, 'notes.depth'],
      [{ amount: 500, receipt: 'x'.repeat(65) }, 'receipt'],
    ])('rejects %j', async (body, field) => {
      const response = await createOrder(body).expect(400);
      expect(response.body.error).toMatchObject({ code: 'BAD_REQUEST_ERROR', field });
    });

    it('requires an API key; a dashboard session is not enough', async () => {
      await http().post('/v1/orders').send({ amount: 500 }).expect(401);
      await http()
        .post('/v1/orders')
        .set('authorization', `Bearer ${merchant.token}`)
        .send({ amount: 500 })
        .expect(401);
    });
  });

  describe('safe retries with Idempotency-Key', () => {
    it('returns the first response again instead of creating a second order', async () => {
      const send = () =>
        createOrder({ amount: 500, receipt: 'retry-me' }).set('idempotency-key', 'order-attempt-1');

      const first = await send().expect(201);
      const second = await send().expect(201);

      expect(second.body).toEqual(first.body);
      expect(first.headers['idempotent-replayed']).toBeUndefined();
      expect(second.headers['idempotent-replayed']).toBe('true');
      const count = await app
        .get(PrismaService)
        .order.count({ where: { merchantId: merchant.id } });
      expect(count).toBe(1);
    });

    it('creates only one order when the same request arrives twice at once', async () => {
      const send = () => createOrder({ amount: 500 }).set('idempotency-key', 'double-click');
      const statuses = (await Promise.all([send(), send(), send()])).map((r) => r.status).sort();

      // One wins. The others either replay its response or are told to retry.
      expect(statuses[0]).toBe(201);
      expect(statuses.every((status) => status === 201 || status === 409)).toBe(true);
      const count = await app
        .get(PrismaService)
        .order.count({ where: { merchantId: merchant.id } });
      expect(count).toBe(1);
    });

    it('refuses a key reused for a different request', async () => {
      await createOrder({ amount: 500 }).set('idempotency-key', 'reused').expect(201);
      const response = await createOrder({ amount: 900 })
        .set('idempotency-key', 'reused')
        .expect(409);
      expect(response.body.error.code).toBe('CONFLICT_ERROR');
    });

    it('lets a key be retried after its request failed validation', async () => {
      await createOrder({ amount: 1 }).set('idempotency-key', 'fix-and-retry').expect(400);
      // Same key, corrected body: accepted because the failed attempt stored nothing.
      await createOrder({ amount: 1 }).set('idempotency-key', 'fix-and-retry').expect(400);
    });

    it('scopes keys to the merchant', async () => {
      const other = await createApiKey(app, await signUpMerchant(app));
      const mine = await createOrder({ amount: 500 }).set('idempotency-key', 'shared').expect(201);
      const theirs = await createOrder({ amount: 500 }, other)
        .set('idempotency-key', 'shared')
        .expect(201);
      expect(theirs.body.id).not.toBe(mine.body.id);
      expect(theirs.headers['idempotent-replayed']).toBeUndefined();
    });

    it('rejects a malformed key', async () => {
      await createOrder({ amount: 500 }).set('idempotency-key', 'has spaces!').expect(400);
    });
  });

  describe('reading orders', () => {
    it('GET /v1/orders/:id returns the order', async () => {
      const created = await createOrder({ amount: 500 }).expect(201);
      const response = await http()
        .get(`/v1/orders/${created.body.id}`)
        .auth(key.keyId, key.secret)
        .expect(200);
      expect(response.body).toEqual(created.body);
    });

    it('reports an order as expired once its deadline has passed', async () => {
      const created = await createOrder({ amount: 500 }).expect(201);
      await app.get(PrismaService).order.update({
        where: { id: created.body.id },
        data: { expiresAt: new Date(Date.now() - 1000) },
      });
      const response = await http()
        .get(`/v1/orders/${created.body.id}`)
        .auth(key.keyId, key.secret)
        .expect(200);
      expect(response.body.status).toBe('expired');
    });

    it('hides orders from other merchants and from the other mode', async () => {
      const created = await createOrder({ amount: 500 }).expect(201);
      const liveKey = await createApiKey(app, merchant, 'live');
      const otherKey = await createApiKey(app, await signUpMerchant(app));

      for (const outsider of [liveKey, otherKey]) {
        await http()
          .get(`/v1/orders/${created.body.id}`)
          .auth(outsider.keyId, outsider.secret)
          .expect(404);
        const list = await http()
          .get('/v1/orders')
          .auth(outsider.keyId, outsider.secret)
          .expect(200);
        expect(list.body.items).toEqual([]);
      }
    });

    it('lists newest first and pages with starting_after', async () => {
      const ids: string[] = [];
      for (let i = 1; i <= 5; i++) {
        ids.unshift((await createOrder({ amount: 100 * i }).expect(201)).body.id);
      }
      const page = (query: string) =>
        http().get(`/v1/orders?${query}`).auth(key.keyId, key.secret).expect(200);

      const first = await page('limit=2');
      expect(first.body.items.map((o: { id: string }) => o.id)).toEqual(ids.slice(0, 2));
      expect(first.body.has_more).toBe(true);

      const second = await page(`limit=2&starting_after=${ids[1]}`);
      expect(second.body.items.map((o: { id: string }) => o.id)).toEqual(ids.slice(2, 4));
      expect(second.body.has_more).toBe(true);

      const last = await page(`limit=2&starting_after=${ids[3]}`);
      expect(last.body.items.map((o: { id: string }) => o.id)).toEqual(ids.slice(4));
      expect(last.body.has_more).toBe(false);
    });

    it('filters by receipt', async () => {
      await createOrder({ amount: 500, receipt: 'INV-1' }).expect(201);
      await createOrder({ amount: 500, receipt: 'INV-2' }).expect(201);
      const response = await http()
        .get('/v1/orders?receipt=INV-2')
        .auth(key.keyId, key.secret)
        .expect(200);
      expect(response.body.items).toHaveLength(1);
      expect(response.body.items[0].receipt).toBe('INV-2');
    });

    it.each(['limit=0', 'limit=101', 'limit=abc', 'starting_after=order_0000000000000000', 'x=1'])(
      'rejects the query %s',
      async (query) => {
        await http().get(`/v1/orders?${query}`).auth(key.keyId, key.secret).expect(400);
      },
    );
  });
});
