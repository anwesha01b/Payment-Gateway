import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { PrismaService } from '../src/infra/prisma/prisma.service.js';
import {
  createTestApp,
  deleteTestMerchants,
  resetRateLimits,
  signUpMerchant,
  type TestMerchant,
} from './support/test-app.js';

describe('API keys (e2e)', () => {
  let app: NestExpressApplication;
  let merchant: TestMerchant;
  const http = () => request(app.getHttpServer());
  const asMerchant = (m: TestMerchant) => ({ authorization: `Bearer ${m.token}` });

  async function createKey(owner: TestMerchant, mode?: 'test' | 'live') {
    const response = await http()
      .post('/v1/api-keys')
      .set(asMerchant(owner))
      .send(mode ? { mode } : {})
      .expect(201);
    return response.body as { id: string; key_id: string; key_secret: string; mode: string };
  }

  beforeAll(async () => {
    app = await createTestApp();
  });

  beforeEach(async () => {
    await resetRateLimits(app);
    merchant = await signUpMerchant(app);
  });

  afterAll(async () => {
    await deleteTestMerchants(app);
    await app.close();
  });

  describe('managing keys from the dashboard', () => {
    it('creates a test key by default and returns the secret once', async () => {
      const key = await createKey(merchant);
      expect(key).toMatchObject({
        id: expect.stringMatching(/^key_[0-9A-Za-z]{16}$/),
        key_id: expect.stringMatching(/^pg_test_[0-9A-Za-z]{16}$/),
        key_secret: expect.stringMatching(/^[0-9A-Za-z]{32}$/),
        mode: 'test',
        revoked_at: null,
      });

      const list = await http().get('/v1/api-keys').set(asMerchant(merchant)).expect(200);
      expect(list.body.items).toHaveLength(1);
      expect(list.body.items[0].key_id).toBe(key.key_id);
      expect(JSON.stringify(list.body)).not.toContain(key.key_secret);
    });

    it('stores only a hash of the secret', async () => {
      const key = await createKey(merchant);
      const row = await app.get(PrismaService).apiKey.findUniqueOrThrow({ where: { id: key.id } });
      expect(row.secretHash).toMatch(/^[0-9a-f]{64}$/);
      expect(row.secretHash).not.toBe(key.key_secret);
    });

    it('marks a live key in its id', async () => {
      const key = await createKey(merchant, 'live');
      expect(key.mode).toBe('live');
      expect(key.key_id).toMatch(/^pg_live_/);
    });

    it('rejects an unknown mode', async () => {
      const response = await http()
        .post('/v1/api-keys')
        .set(asMerchant(merchant))
        .send({ mode: 'production' })
        .expect(400);
      expect(response.body.error.field).toBe('mode');
    });

    it('requires a dashboard session', async () => {
      await http().post('/v1/api-keys').send({}).expect(401);
      await http().get('/v1/api-keys').expect(401);
    });

    it('shows a merchant only their own keys', async () => {
      await createKey(merchant);
      const other = await signUpMerchant(app);
      const list = await http().get('/v1/api-keys').set(asMerchant(other)).expect(200);
      expect(list.body.items).toEqual([]);
    });

    it('does not let one merchant revoke another merchant’s key', async () => {
      const key = await createKey(merchant);
      const other = await signUpMerchant(app);
      await http().delete(`/v1/api-keys/${key.id}`).set(asMerchant(other)).expect(404);

      await http().get('/v1/account').auth(key.key_id, key.key_secret).expect(200);
    });

    it('caps active keys at 10 per mode', async () => {
      for (let i = 0; i < 10; i++) {
        await createKey(merchant);
      }
      const response = await http()
        .post('/v1/api-keys')
        .set(asMerchant(merchant))
        .send({})
        .expect(409);
      expect(response.body.error.code).toBe('CONFLICT_ERROR');
      // The cap is per mode: a live key is still allowed.
      await createKey(merchant, 'live');
    });
  });

  describe('authenticating with a key', () => {
    it('accepts the key id and secret over basic auth and reports the mode', async () => {
      const key = await createKey(merchant, 'live');
      const response = await http().get('/v1/account').auth(key.key_id, key.key_secret).expect(200);
      expect(response.body).toEqual({ merchant_id: merchant.id, name: 'Test Shop', mode: 'live' });
      expect(response.headers['ratelimit-limit']).toBe('600');
    });

    it('records when the key was last used', async () => {
      const key = await createKey(merchant);
      await http().get('/v1/account').auth(key.key_id, key.key_secret).expect(200);

      const prisma = app.get(PrismaService);
      await vi.waitFor(async () => {
        const row = await prisma.apiKey.findUniqueOrThrow({ where: { id: key.id } });
        expect(row.lastUsedAt).toBeInstanceOf(Date);
      });
    });

    it.each([
      ['a wrong secret', (key: { key_id: string }) => [key.key_id, 'x'.repeat(32)]],
      ['an unknown key id', () => ['pg_test_0000000000000000', 'x'.repeat(32)]],
    ])('rejects %s with the same response', async (_name, credentials) => {
      const key = await createKey(merchant);
      const [username, password] = credentials(key);
      const response = await http().get('/v1/account').auth(username!, password!).expect(401);
      expect(response.body.error).toMatchObject({
        code: 'AUTHENTICATION_ERROR',
        description: 'Invalid API key',
      });
    });

    it('rejects a request with no credentials and a dashboard token', async () => {
      await http().get('/v1/account').expect(401);
      await http().get('/v1/account').set(asMerchant(merchant)).expect(401);
    });

    it('stops accepting a key the moment it is revoked', async () => {
      const key = await createKey(merchant);
      await http().get('/v1/account').auth(key.key_id, key.key_secret).expect(200);

      await http().delete(`/v1/api-keys/${key.id}`).set(asMerchant(merchant)).expect(204);
      await http().get('/v1/account').auth(key.key_id, key.key_secret).expect(401);

      // Revoking twice is a 404: there is no active key with that id any more.
      await http().delete(`/v1/api-keys/${key.id}`).set(asMerchant(merchant)).expect(404);
      const list = await http().get('/v1/api-keys').set(asMerchant(merchant)).expect(200);
      expect(list.body.items[0].revoked_at).toEqual(expect.any(String));
    });
  });
});
