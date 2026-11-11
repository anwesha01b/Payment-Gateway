import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { PrismaService } from '../src/infra/prisma/prisma.service.js';
import { ExpiryService } from '../src/modules/maintenance/expiry.service.js';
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

describe('Automatic expiry (e2e)', () => {
  let app: NestExpressApplication;
  let merchant: TestMerchant;
  let key: TestApiKey;
  const http = () => request(app.getHttpServer());
  const prisma = () => app.get(PrismaService);
  const post = (path: string, body: object = {}) =>
    http().post(`/v1${path}`).auth(key.keyId, key.secret).send(body);

  const passDeadline = (orderId: string) =>
    prisma().order.update({
      where: { id: orderId },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });
  const orderStatus = async (id: string) =>
    (await prisma().order.findUniqueOrThrow({ where: { id } })).status;
  const paymentStatus = async (id: string) =>
    (await prisma().payment.findUniqueOrThrow({ where: { id } })).status;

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

  it('expires an unpaid order and its open payment, and records both events', async () => {
    const payment = await startPayment(app, key);
    await passDeadline(payment.orderId);

    await app.get(ExpiryService).expireOrders();

    expect(await orderStatus(payment.orderId)).toBe('expired');
    expect(await paymentStatus(payment.id)).toBe('expired');
    expect(await eventTypes(app, merchant.id)).toEqual(['order.expired', 'payment.expired']);
  });

  it('expires each order only once', async () => {
    const payment = await startPayment(app, key);
    await passDeadline(payment.orderId);

    await app.get(ExpiryService).expireOrders();
    await app.get(ExpiryService).expireOrders();

    expect(await eventTypes(app, merchant.id)).toEqual(['order.expired', 'payment.expired']);
  });

  it('leaves alone orders that are still within their deadline or already paid', async () => {
    const open = await startPayment(app, key);
    const paid = await startPayment(app, key);
    await post(`/payments/${paid.id}/simulate`, { outcome: 'success' }).expect(200);
    await passDeadline(paid.orderId);

    await app.get(ExpiryService).expireOrders();

    expect(await orderStatus(open.orderId)).toBe('attempted');
    expect(await paymentStatus(open.id)).toBe('created');
    expect(await orderStatus(paid.orderId)).toBe('paid');
    expect(await eventTypes(app, merchant.id)).not.toContain('order.expired');
  });

  it('keeps a payment the customer reported as paid, so the merchant can still confirm it', async () => {
    const payment = await startPayment(app, key);
    await post(`/payments/${payment.id}/utr`, { utr: '412345678901' }).expect(200);
    await passDeadline(payment.orderId);

    await app.get(ExpiryService).expireOrders();

    expect(await orderStatus(payment.orderId)).toBe('expired');
    expect(await paymentStatus(payment.id)).toBe('pending_verification');

    await post(`/payments/${payment.id}/confirm`).expect(200);
    expect(await orderStatus(payment.orderId)).toBe('paid');
  });

  it('lets an expired payment be captured if the money arrives late', async () => {
    const payment = await startPayment(app, key);
    await passDeadline(payment.orderId);
    await app.get(ExpiryService).expireOrders();

    await post(`/payments/${payment.id}/confirm`, { utr: '412345678901' }).expect(200);

    expect(await paymentStatus(payment.id)).toBe('captured');
    expect(await orderStatus(payment.orderId)).toBe('paid');
  });

  it('refuses a new payment for an expired order', async () => {
    const payment = await startPayment(app, key);
    await passDeadline(payment.orderId);
    await app.get(ExpiryService).expireOrders();
    await post(`/orders/${payment.orderId}/payments`, { method: 'upi' }).expect(409);
  });

  it('forgets idempotency keys after a day and keeps recent ones', async () => {
    const create = (idempotencyKey: string) =>
      post('/orders', { amount: 500 }).set('idempotency-key', idempotencyKey).expect(201);
    await create('old-key');
    await create('fresh-key');
    await prisma().idempotencyKey.updateMany({
      where: { merchantId: merchant.id, key: 'old-key' },
      data: { createdAt: new Date(Date.now() - 25 * 60 * 60 * 1000) },
    });

    await app.get(ExpiryService).purgeIdempotencyKeys();

    const remaining = await prisma().idempotencyKey.findMany({
      where: { merchantId: merchant.id },
    });
    expect(remaining.map((row) => row.key)).toEqual(['fresh-key']);
  });
});
