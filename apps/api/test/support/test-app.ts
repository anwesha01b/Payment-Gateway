import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { randomToken } from '@paygate/shared';
import request from 'supertest';
import { AppModule } from '../../src/app.module.js';
import { configureApp } from '../../src/bootstrap.js';
import { RATE_LIMIT_KEY_PREFIX } from '../../src/common/rate-limit/rate-limiter.service.js';
import { PrismaService } from '../../src/infra/prisma/prisma.service.js';
import { RedisService } from '../../src/infra/redis/redis.service.js';

/** Every merchant created by a test uses this domain, so cleanup can find them. */
const TEST_EMAIL_DOMAIN = '@e2e.paygate.test';

export const TEST_PASSWORD = 'correct horse battery';

/** Boots the full application, configured exactly as in production. */
export async function createTestApp(): Promise<NestExpressApplication> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>();
  configureApp(app);
  await app.init();
  return app;
}

export function uniqueEmail(): string {
  return `merchant-${randomToken(12).toLowerCase()}${TEST_EMAIL_DOMAIN}`;
}

export interface TestMerchant {
  id: string;
  email: string;
  token: string;
}

export async function signUpMerchant(app: NestExpressApplication): Promise<TestMerchant> {
  const email = uniqueEmail();
  const response = await request(app.getHttpServer())
    .post('/v1/auth/signup')
    .send({ name: 'Test Shop', email, password: TEST_PASSWORD })
    .expect(201);
  return { id: response.body.merchant.id, email, token: response.body.session.token };
}

export interface TestApiKey {
  id: string;
  keyId: string;
  secret: string;
}

export async function createApiKey(
  app: NestExpressApplication,
  merchant: TestMerchant,
  mode: 'test' | 'live' = 'test',
): Promise<TestApiKey> {
  const response = await request(app.getHttpServer())
    .post('/v1/api-keys')
    .set('authorization', `Bearer ${merchant.token}`)
    .send({ mode })
    .expect(201);
  return { id: response.body.id, keyId: response.body.key_id, secret: response.body.key_secret };
}

/** Clears rate-limit counters so one test's requests cannot throttle the next. */
export async function resetRateLimits(app: NestExpressApplication): Promise<void> {
  const redis = app.get(RedisService).client;
  const keys = await redis.keys(`${RATE_LIMIT_KEY_PREFIX}*`);
  if (keys.length > 0) {
    await redis.del(...keys);
  }
}

export async function deleteTestMerchants(app: NestExpressApplication): Promise<void> {
  const prisma = app.get(PrismaService);
  const testMerchant = { email: { endsWith: TEST_EMAIL_DOMAIN } };
  // Children first: every table below has a foreign key to the one after it or to merchants.
  await prisma.webhookDelivery.deleteMany({ where: { endpoint: { merchant: testMerchant } } });
  await prisma.webhookEndpoint.deleteMany({ where: { merchant: testMerchant } });
  await prisma.event.deleteMany({ where: { merchant: testMerchant } });
  await prisma.refund.deleteMany({ where: { merchant: testMerchant } });
  await prisma.payment.deleteMany({ where: { merchant: testMerchant } });
  await prisma.order.deleteMany({ where: { merchant: testMerchant } });
  await prisma.receivingAccount.deleteMany({ where: { merchant: testMerchant } });
  await prisma.idempotencyKey.deleteMany({ where: { merchant: testMerchant } });
  await prisma.apiKey.deleteMany({ where: { merchant: testMerchant } });
  await prisma.merchant.deleteMany({ where: testMerchant });
}

export interface TestPayment {
  id: string;
  orderId: string;
  /** The payment id without its prefix: what appears in the customer's bank transfer. */
  reference: string;
}

/** Creates an order and starts a UPI payment for it. */
export async function startPayment(
  app: NestExpressApplication,
  key: TestApiKey,
  amount = 49950,
): Promise<TestPayment> {
  const http = request(app.getHttpServer());
  const order = await http.post('/v1/orders').auth(key.keyId, key.secret).send({ amount });
  expect(order.status).toBe(201);
  const payment = await http
    .post(`/v1/orders/${order.body.id}/payments`)
    .auth(key.keyId, key.secret)
    .send({ method: 'upi' });
  expect(payment.status).toBe(201);
  return {
    id: payment.body.id,
    orderId: order.body.id,
    reference: payment.body.instructions.reference,
  };
}

/** Event types recorded for a merchant, oldest first. */
export async function eventTypes(app: NestExpressApplication, merchantId: string) {
  const events = await app.get(PrismaService).event.findMany({
    where: { merchantId },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
  return events.map((event) => event.type);
}
