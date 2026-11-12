import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { constructEvent, PayGate, PayGateSignatureError } from './index.js';

const secret = 'whsec_test_secret';
const body = JSON.stringify({
  id: 'evt_1',
  type: 'payment.captured',
  mode: 'test',
  created_at: '2026-11-12T10:00:00.000Z',
  data: { id: 'pay_1', status: 'captured', amount: 49950 },
});
const at = 1_800_000_000;

/** Signs the way the PayGate server does: HMAC-SHA256 over "<timestamp>.<body>". */
const sign = (payload = body, key = secret, timestamp = at) =>
  `t=${timestamp},v1=${createHmac('sha256', key).update(`${timestamp}.${payload}`).digest('hex')}`;

describe('constructEvent', () => {
  it('returns the event from a genuine webhook', () => {
    const event = constructEvent<{ id: string }>(body, sign(), secret, { nowSeconds: at + 10 });
    expect(event).toMatchObject({ id: 'evt_1', type: 'payment.captured', mode: 'test' });
    expect(event.data.id).toBe('pay_1');
  });

  it('accepts the body as a Buffer and the header as an array', () => {
    const event = constructEvent(Buffer.from(body), [sign()], secret, { nowSeconds: at });
    expect(event.id).toBe('evt_1');
  });

  it('is available on the class and on a client', () => {
    expect(PayGate.webhooks.constructEvent).toBe(constructEvent);
    const client = new PayGate({ keyId: 'pg_test_abc', keySecret: 'x' });
    expect(client.webhooks.constructEvent).toBe(constructEvent);
  });

  it('refuses a body that was changed after signing', () => {
    const tampered = body.replace('49950', '1');
    expect(() => constructEvent(tampered, sign(), secret, { nowSeconds: at })).toThrow(
      PayGateSignatureError,
    );
  });

  it('refuses a body that was parsed and re-serialised, and says why that fails', () => {
    const reserialised = JSON.stringify(JSON.parse(body), null, 2);
    expect(() => constructEvent(reserialised, sign(), secret, { nowSeconds: at })).toThrow(
      /raw request body/,
    );
  });

  it('refuses a signature made with another secret', () => {
    expect(() =>
      constructEvent(body, sign(body, 'whsec_other'), secret, { nowSeconds: at }),
    ).toThrow(PayGateSignatureError);
  });

  it('refuses a genuine webhook that is too old, which may be a replay', () => {
    expect(() => constructEvent(body, sign(), secret, { nowSeconds: at + 301 })).toThrow(/too old/);
    expect(constructEvent(body, sign(), secret, { nowSeconds: at + 300 }).id).toBe('evt_1');
    expect(
      constructEvent(body, sign(), secret, { nowSeconds: at + 900, toleranceSeconds: 1000 }).id,
    ).toBe('evt_1');
  });

  it('refuses a timestamp edited to look recent', () => {
    const edited = sign().replace(`t=${at}`, `t=${at + 5000}`);
    expect(() => constructEvent(body, edited, secret, { nowSeconds: at + 5000 })).toThrow(
      PayGateSignatureError,
    );
  });

  it.each([undefined, '', 'garbage', 't=abc,v1=00', `t=${at}`, 'v1=abcdef'])(
    'refuses the missing or malformed header %j',
    (header) => {
      expect(() => constructEvent(body, header, secret, { nowSeconds: at })).toThrow(
        PayGateSignatureError,
      );
    },
  );
});
