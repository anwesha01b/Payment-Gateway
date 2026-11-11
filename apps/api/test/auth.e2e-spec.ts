import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { PrismaService } from '../src/infra/prisma/prisma.service.js';
import {
  createTestApp,
  deleteTestMerchants,
  resetRateLimits,
  signUpMerchant,
  TEST_PASSWORD,
  uniqueEmail,
} from './support/test-app.js';

describe('Sign-up, login and sessions (e2e)', () => {
  let app: NestExpressApplication;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createTestApp();
  });

  beforeEach(async () => {
    await resetRateLimits(app);
  });

  afterAll(async () => {
    await deleteTestMerchants(app);
    await app.close();
  });

  describe('POST /v1/auth/signup', () => {
    it('creates a merchant and signs them in', async () => {
      const email = uniqueEmail();
      const response = await http()
        .post('/v1/auth/signup')
        .send({ name: '  Asha Textiles ', email: email.toUpperCase(), password: TEST_PASSWORD })
        .expect(201);

      expect(response.body.merchant).toEqual({
        id: expect.stringMatching(/^mer_[0-9A-Za-z]{16}$/),
        name: 'Asha Textiles',
        email,
        created_at: expect.any(String),
      });
      expect(response.body.session.token).toMatch(/^sess_[0-9A-Za-z]{40}$/);
      expect(new Date(response.body.session.expires_at).getTime()).toBeGreaterThan(Date.now());
    });

    it('stores a salted hash, never the password', async () => {
      const merchant = await signUpMerchant(app);
      const row = await app
        .get(PrismaService)
        .merchant.findUniqueOrThrow({ where: { id: merchant.id } });
      expect(row.passwordHash).toMatch(/^scrypt\$15\$8\$3\$/);
      expect(row.passwordHash).not.toContain(TEST_PASSWORD);
    });

    it('rejects an email that is already registered, whatever its letter case', async () => {
      const merchant = await signUpMerchant(app);
      const response = await http()
        .post('/v1/auth/signup')
        .send({ name: 'Copy', email: merchant.email.toUpperCase(), password: TEST_PASSWORD })
        .expect(409);
      expect(response.body.error).toMatchObject({ code: 'CONFLICT_ERROR', field: 'email' });
    });

    it.each([
      [{ email: 'a@e2e.paygate.test', password: TEST_PASSWORD }, 'name'],
      [{ name: 'Shop', email: 'not-an-email', password: TEST_PASSWORD }, 'email'],
      [{ name: 'Shop', email: 'a@e2e.paygate.test', password: 'short' }, 'password'],
    ])('rejects invalid input %j and names the field', async (body, field) => {
      const response = await http().post('/v1/auth/signup').send(body).expect(400);
      expect(response.body.error).toMatchObject({ code: 'BAD_REQUEST_ERROR', field });
    });

    it('rejects fields it does not know', async () => {
      await http()
        .post('/v1/auth/signup')
        .send({ name: 'Shop', email: uniqueEmail(), password: TEST_PASSWORD, is_admin: true })
        .expect(400);
    });
  });

  describe('POST /v1/auth/login', () => {
    it('signs in with the right password', async () => {
      const merchant = await signUpMerchant(app);
      const response = await http()
        .post('/v1/auth/login')
        .send({ email: merchant.email, password: TEST_PASSWORD })
        .expect(200);
      expect(response.body.merchant.id).toBe(merchant.id);
      expect(response.body.session.token).not.toBe(merchant.token);
    });

    it('answers a wrong password and an unknown email identically', async () => {
      const merchant = await signUpMerchant(app);
      const wrongPassword = await http()
        .post('/v1/auth/login')
        .send({ email: merchant.email, password: 'not the password' })
        .expect(401);
      const unknownEmail = await http()
        .post('/v1/auth/login')
        .send({ email: uniqueEmail(), password: TEST_PASSWORD })
        .expect(401);

      const { request_id: _a, ...first } = wrongPassword.body.error;
      const { request_id: _b, ...second } = unknownEmail.body.error;
      expect(first).toEqual(second);
      expect(first).toEqual({
        code: 'AUTHENTICATION_ERROR',
        description: 'Invalid email or password',
      });
    });

    it('blocks an address after 10 attempts in a minute', async () => {
      const body = { email: uniqueEmail(), password: 'guess' };
      for (let attempt = 1; attempt <= 10; attempt++) {
        await http().post('/v1/auth/login').send(body).expect(401);
      }
      const blocked = await http().post('/v1/auth/login').send(body).expect(429);
      expect(blocked.body.error.code).toBe('RATE_LIMIT_ERROR');
      expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
      expect(blocked.headers['ratelimit-remaining']).toBe('0');
    });
  });

  describe('sessions', () => {
    it('GET /v1/auth/me returns the signed-in merchant', async () => {
      const merchant = await signUpMerchant(app);
      const response = await http()
        .get('/v1/auth/me')
        .set('authorization', `Bearer ${merchant.token}`)
        .expect(200);
      expect(response.body).toMatchObject({ id: merchant.id, email: merchant.email });
      expect(response.body).not.toHaveProperty('passwordHash');
      expect(response.body).not.toHaveProperty('password_hash');
    });

    it.each([
      ['no header', undefined],
      ['a made-up token', 'Bearer sess_0000000000000000000000000000000000000000'],
      ['the wrong scheme', 'Basic abc'],
    ])('rejects %s', async (_name, header) => {
      const call = http().get('/v1/auth/me');
      const response = await (header ? call.set('authorization', header) : call).expect(401);
      expect(response.body.error.code).toBe('AUTHENTICATION_ERROR');
    });

    it('logout ends the session immediately', async () => {
      const merchant = await signUpMerchant(app);
      const authorization = `Bearer ${merchant.token}`;
      await http().post('/v1/auth/logout').set('authorization', authorization).expect(204);
      await http().get('/v1/auth/me').set('authorization', authorization).expect(401);
    });
  });
});
