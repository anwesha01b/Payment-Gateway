import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { PrismaService } from '../src/infra/prisma/prisma.service.js';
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

describe('Matching a bank statement (e2e)', () => {
  let app: NestExpressApplication;
  let merchant: TestMerchant;
  let key: TestApiKey;
  const http = () => request(app.getHttpServer());

  const post = (path: string, body: object, as = key) =>
    http().post(`/v1${path}`).auth(as.keyId, as.secret).send(body);
  const match = (entries: object[], as = key) => post('/reconciliation/match', { entries }, as);
  const statusOf = async (paymentId: string) =>
    (await app.get(PrismaService).payment.findUniqueOrThrow({ where: { id: paymentId } })).status;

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

  it('captures a payment whose submitted reference and amount appear on the statement', async () => {
    const payment = await startPayment(app, key, 49950);
    await post(`/payments/${payment.id}/utr`, { utr: '412345678901' }).expect(200);

    const response = await match([{ amount: 49950, utr: '412345678901' }]).expect(200);

    expect(response.body.results).toEqual([
      { index: 0, outcome: 'matched', payment_id: payment.id },
    ]);
    expect(response.body.summary).toMatchObject({ matched: 1, unmatched: 0 });

    const fetched = await http()
      .get(`/v1/payments/${payment.id}`)
      .auth(key.keyId, key.secret)
      .expect(200);
    expect(fetched.body).toMatchObject({
      status: 'captured',
      verification_source: 'statement_match',
      utr: '412345678901',
    });
  });

  it('finds the reference inside the statement narration', async () => {
    const payment = await startPayment(app, key, 49950);
    await post(`/payments/${payment.id}/utr`, { utr: '412345678901' }).expect(200);

    const response = await match([
      { amount: 49950, description: 'UPI/412345678901/Order INV-42/ravi@ybl/HDFC BANK' },
    ]).expect(200);

    expect(response.body.results[0]).toMatchObject({ outcome: 'matched', payment_id: payment.id });
  });

  it('matches by the payment reference even if the customer never reported paying', async () => {
    const payment = await startPayment(app, key, 49950);

    const response = await match([
      {
        amount: 49950,
        utr: 'ICICN12026111100001',
        // Banks often upper-case the narration.
        description: `NEFT-RAVI KUMAR-${payment.reference.toUpperCase()}`,
      },
    ]).expect(200);

    expect(response.body.results[0]).toMatchObject({ outcome: 'matched', payment_id: payment.id });
    const row = await app
      .get(PrismaService)
      .payment.findUniqueOrThrow({ where: { id: payment.id } });
    expect(row).toMatchObject({ status: 'captured', utr: 'ICICN12026111100001' });
  });

  it('does not capture when the amount differs', async () => {
    const payment = await startPayment(app, key, 49950);
    await post(`/payments/${payment.id}/utr`, { utr: '412345678901' }).expect(200);

    const response = await match([{ amount: 49900, utr: '412345678901' }]).expect(200);

    expect(response.body.results[0]).toMatchObject({
      outcome: 'amount_mismatch',
      payment_id: payment.id,
    });
    expect(await statusOf(payment.id)).toBe('pending_verification');
  });

  it('reports lines that fit nothing, and handles a mixed statement line by line', async () => {
    const paid = await startPayment(app, key, 10000);
    const unpaid = await startPayment(app, key, 20000);
    await post(`/payments/${paid.id}/utr`, { utr: '412345678901' }).expect(200);

    const response = await match([
      { amount: 99900, utr: '999999999999' },
      { amount: 10000, utr: '412345678901' },
      { amount: 5000, description: 'Salary credit' },
    ]).expect(200);

    expect(response.body.results.map((r: { outcome: string }) => r.outcome)).toEqual([
      'unmatched',
      'matched',
      'unmatched',
    ]);
    expect(response.body.summary).toEqual({
      matched: 1,
      already_captured: 0,
      amount_mismatch: 0,
      ambiguous: 0,
      conflict: 0,
      unmatched: 2,
    });
    expect(await statusOf(unpaid.id)).toBe('created');
  });

  it('is safe to upload the same statement twice', async () => {
    const payment = await startPayment(app, key, 49950);
    await post(`/payments/${payment.id}/utr`, { utr: '412345678901' }).expect(200);
    const statement = [{ amount: 49950, utr: '412345678901' }];

    await match(statement).expect(200);
    const again = await match(statement).expect(200);

    expect(again.body.results[0]).toEqual({
      index: 0,
      outcome: 'already_captured',
      payment_id: payment.id,
    });
    const captured = await app.get(PrismaService).event.count({
      where: { merchantId: merchant.id, type: 'payment.captured' },
    });
    expect(captured).toBe(1);
  });

  it('reports a conflict when the matched payment’s order was paid another way', async () => {
    const first = await startPayment(app, key, 49950);
    const second = await post(`/orders/${first.orderId}/payments`, { method: 'upi' }).expect(201);
    await post(`/payments/${second.body.id}/utr`, { utr: '412345678901' }).expect(200);
    await post(`/payments/${first.id}/confirm`, {}).expect(200);

    const response = await match([{ amount: 49950, utr: '412345678901' }]).expect(200);

    expect(response.body.results[0]).toMatchObject({
      outcome: 'conflict',
      payment_id: second.body.id,
    });
    expect(response.body.results[0].detail).toContain('already paid');
  });

  it('never matches another merchant’s payment', async () => {
    const payment = await startPayment(app, key, 49950);
    await post(`/payments/${payment.id}/utr`, { utr: '412345678901' }).expect(200);
    const otherKey = await createApiKey(app, await signUpMerchant(app));

    const response = await match([{ amount: 49950, utr: '412345678901' }], otherKey).expect(200);

    expect(response.body.results[0].outcome).toBe('unmatched');
    expect(await statusOf(payment.id)).toBe('pending_verification');
  });

  it.each([
    [{ entries: [] }],
    [{ entries: [{ amount: 100 }] }],
    [{ entries: [{ amount: 10.5, utr: '412345678901' }] }],
    [{ entries: [{ utr: '412345678901' }] }],
    [{ entries: Array.from({ length: 501 }, () => ({ amount: 100, utr: '412345678901' })) }],
    [{}],
  ])('rejects a malformed statement', async (body) => {
    await post('/reconciliation/match', body).expect(400);
  });

  it('accepts a full statement of 500 lines with long descriptions', async () => {
    const entries = Array.from({ length: 500 }, (_unused, index) => ({
      amount: 10_000 + index,
      description: `NEFT CREDIT ${index} `.padEnd(480, 'X'),
    }));
    // About 250 KB of JSON: well past the 100 KB most servers allow by default.
    expect(JSON.stringify({ entries }).length).toBeGreaterThan(200_000);

    const response = await match(entries).expect(200);
    expect(response.body.summary.unmatched).toBe(500);
  });

  it('refuses a request body far larger than any real statement', async () => {
    const response = await http()
      .post('/v1/reconciliation/match')
      .auth(key.keyId, key.secret)
      .set('content-type', 'application/json')
      .send(JSON.stringify({ entries: [], padding: 'x'.repeat(1_500_000) }))
      .expect(413);
    expect(response.body.error.code).toBeDefined();
  });

  it('requires an API key', async () => {
    await http().post('/v1/reconciliation/match').send({ entries: [] }).expect(401);
  });
});
