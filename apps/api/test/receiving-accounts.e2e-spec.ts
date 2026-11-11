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

const UPI = { type: 'upi', payee_name: 'Asha Textiles', vpa: 'ashatextiles@okhdfcbank' };
const BANK = {
  type: 'bank_account',
  payee_name: 'Asha Textiles Pvt Ltd',
  account_number: '50100123456789',
  ifsc: 'HDFC0001234',
};

describe('Receiving accounts (e2e)', () => {
  let app: NestExpressApplication;
  let merchant: TestMerchant;
  const http = () => request(app.getHttpServer());
  const as = (m: TestMerchant) => ({ authorization: `Bearer ${m.token}` });

  async function addAccount(body: object, owner = merchant) {
    const response = await http().post('/v1/receiving-accounts').set(as(owner)).send(body);
    expect(response.status).toBe(201);
    return response.body;
  }

  async function listAccounts(owner = merchant) {
    const response = await http().get('/v1/receiving-accounts').set(as(owner)).expect(200);
    return response.body.items as Array<{ id: string; is_default: boolean; type: string }>;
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

  it('adds a UPI id, normalised, and makes the first one the default', async () => {
    const account = await addAccount({ ...UPI, vpa: '  AshaTextiles@OKHDFCBANK ' });
    expect(account).toEqual({
      id: expect.stringMatching(/^acct_[0-9A-Za-z]{16}$/),
      type: 'upi',
      label: 'ashatextiles@okhdfcbank',
      payee_name: 'Asha Textiles',
      vpa: 'ashatextiles@okhdfcbank',
      account_number_last4: null,
      ifsc: null,
      is_default: true,
      created_at: expect.any(String),
    });
  });

  it('adds a bank account, shows only its last four digits and encrypts the rest', async () => {
    const account = await addAccount({ ...BANK, ifsc: 'hdfc0001234' });
    expect(account).toMatchObject({
      type: 'bank_account',
      label: 'Bank account ending 6789',
      account_number_last4: '6789',
      ifsc: 'HDFC0001234',
      vpa: null,
      is_default: true,
    });
    expect(JSON.stringify(account)).not.toContain(BANK.account_number);

    const row = await app
      .get(PrismaService)
      .receivingAccount.findUniqueOrThrow({ where: { id: account.id } });
    expect(row.accountNumberEncrypted).toMatch(/^v1\./);
    expect(row.accountNumberEncrypted).not.toContain(BANK.account_number);
  });

  it.each([
    [{ ...UPI, vpa: 'not-a-upi-id' }, 'vpa'],
    [{ ...UPI, payee_name: '' }, 'payee_name'],
    [{ ...BANK, ifsc: 'HDFC1001234' }, 'ifsc'],
    [{ ...BANK, account_number: '12ab' }, 'account_number'],
    [{ ...UPI, type: 'wallet' }, 'type'],
    [{ ...UPI, account_number: '50100123456789' }, ''],
  ])('rejects invalid input %j', async (body, field) => {
    const response = await http()
      .post('/v1/receiving-accounts')
      .set(as(merchant))
      .send(body)
      .expect(400);
    expect(response.body.error.code).toBe('BAD_REQUEST_ERROR');
    if (field) {
      expect(response.body.error.field).toBe(field);
    }
  });

  it('refuses the same UPI id twice', async () => {
    await addAccount(UPI);
    const response = await http()
      .post('/v1/receiving-accounts')
      .set(as(merchant))
      .send(UPI)
      .expect(409);
    expect(response.body.error.field).toBe('vpa');
  });

  it('keeps one default per account type', async () => {
    const firstUpi = await addAccount(UPI);
    const secondUpi = await addAccount({ ...UPI, vpa: 'asha2@ybl' });
    const bank = await addAccount(BANK);
    expect(secondUpi.is_default).toBe(false);
    expect(bank.is_default).toBe(true);

    await http()
      .post(`/v1/receiving-accounts/${secondUpi.id}/default`)
      .set(as(merchant))
      .expect(200);

    const defaults = (await listAccounts()).filter((a) => a.is_default).map((a) => a.id);
    expect(defaults.sort()).toEqual([secondUpi.id, bank.id].sort());
    expect(defaults).not.toContain(firstUpi.id);
  });

  it('can add a new account as the default straight away', async () => {
    await addAccount(UPI);
    const replacement = await addAccount({ ...UPI, vpa: 'asha2@ybl', make_default: true });
    const accounts = await listAccounts();
    expect(accounts.filter((a) => a.is_default).map((a) => a.id)).toEqual([replacement.id]);
  });

  it('removing the default hands it to another account of the same type', async () => {
    const first = await addAccount(UPI);
    const second = await addAccount({ ...UPI, vpa: 'asha2@ybl' });

    await http().delete(`/v1/receiving-accounts/${first.id}`).set(as(merchant)).expect(204);

    expect(await listAccounts()).toEqual([
      expect.objectContaining({ id: second.id, is_default: true }),
    ]);
    // Removed accounts are gone from the API, so a second removal finds nothing.
    await http().delete(`/v1/receiving-accounts/${first.id}`).set(as(merchant)).expect(404);
  });

  it('keeps each merchant’s accounts private', async () => {
    const account = await addAccount(UPI);
    const other = await signUpMerchant(app);

    expect(await listAccounts(other)).toEqual([]);
    await http().delete(`/v1/receiving-accounts/${account.id}`).set(as(other)).expect(404);
    await http().post(`/v1/receiving-accounts/${account.id}/default`).set(as(other)).expect(404);
    // Two merchants may each register the same UPI id.
    await addAccount(UPI, other);
  });

  it('requires a dashboard session', async () => {
    await http().get('/v1/receiving-accounts').expect(401);
    await http().post('/v1/receiving-accounts').send(UPI).expect(401);
  });
});
