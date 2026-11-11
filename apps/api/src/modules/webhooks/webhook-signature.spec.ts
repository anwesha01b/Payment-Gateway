import { signWebhook, verifyWebhookSignature } from './webhook-signature.js';

const secret = 'whsec_test_secret';
const body = '{"id":"evt_1","type":"payment.captured"}';
const at = 1_800_000_000;

describe('webhook signatures', () => {
  it('has the documented format and is repeatable', () => {
    expect(signWebhook(secret, body, at)).toMatch(/^t=1800000000,v1=[0-9a-f]{64}$/);
    expect(signWebhook(secret, body, at)).toBe(signWebhook(secret, body, at));
  });

  it('accepts a genuine, recent signature', () => {
    const header = signWebhook(secret, body, at);
    expect(verifyWebhookSignature(secret, body, header, { nowSeconds: at + 60 })).toBe(true);
  });

  it('rejects a body changed after signing', () => {
    const header = signWebhook(secret, body, at);
    const tampered = body.replace('captured', 'refunded');
    expect(verifyWebhookSignature(secret, tampered, header, { nowSeconds: at })).toBe(false);
  });

  it('rejects a signature made with another secret', () => {
    const header = signWebhook('whsec_other', body, at);
    expect(verifyWebhookSignature(secret, body, header, { nowSeconds: at })).toBe(false);
  });

  it('rejects an old request that is replayed, and one dated in the future', () => {
    const header = signWebhook(secret, body, at);
    expect(verifyWebhookSignature(secret, body, header, { nowSeconds: at + 301 })).toBe(false);
    expect(verifyWebhookSignature(secret, body, header, { nowSeconds: at - 301 })).toBe(false);
    expect(verifyWebhookSignature(secret, body, header, { nowSeconds: at + 300 })).toBe(true);
  });

  it('rejects a timestamp altered to look recent', () => {
    const header = signWebhook(secret, body, at).replace(`t=${at}`, `t=${at + 10_000}`);
    expect(verifyWebhookSignature(secret, body, header, { nowSeconds: at + 10_000 })).toBe(false);
  });

  it.each([undefined, '', 'garbage', 't=abc,v1=00', 't=1800000000', 'v1=abcdef'])(
    'rejects the malformed header %j',
    (header) => {
      expect(verifyWebhookSignature(secret, body, header, { nowSeconds: at })).toBe(false);
    },
  );
});
