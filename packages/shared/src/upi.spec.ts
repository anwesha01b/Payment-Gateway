import { describe, expect, it } from 'vitest';
import { buildUpiLink, isValidVpa } from './upi.js';

describe('isValidVpa', () => {
  it.each(['ashatextiles@okhdfcbank', '9876543210@ybl', 'a.b-c_d@upi', 'shop1@axl'])(
    'accepts %s',
    (vpa) => {
      expect(isValidVpa(vpa)).toBe(true);
    },
  );

  it.each([
    '',
    'noatsign',
    '@ybl',
    'a@',
    'two@@ybl',
    'has space@ybl',
    'a@b',
    'shop@ok.bank',
    'x@1bank',
  ])('rejects %j', (vpa) => {
    expect(isValidVpa(vpa)).toBe(false);
  });
});

describe('buildUpiLink', () => {
  const request = {
    vpa: 'ashatextiles@okhdfcbank',
    payeeName: 'Asha Textiles',
    amount: 49950,
    reference: '9A33XWu170gUtm8k',
  };

  it('builds a link that pays the merchant the exact amount', () => {
    expect(buildUpiLink(request)).toBe(
      'upi://pay?pa=ashatextiles@okhdfcbank&pn=Asha%20Textiles&am=499.50&cu=INR&tr=9A33XWu170gUtm8k',
    );
  });

  it('adds the note, encoded and limited to 50 characters', () => {
    const link = buildUpiLink({ ...request, note: `Order #42 & more ${'x'.repeat(60)}` });
    const note = decodeURIComponent(link.split('&tn=')[1]!);
    expect(note).toHaveLength(50);
    expect(note.startsWith('Order #42 & more ')).toBe(true);
    // The "&" inside the note must not start a new parameter.
    expect(link.split('&')).toHaveLength(6);
  });

  it('cannot be hijacked by special characters in the payee name', () => {
    const link = buildUpiLink({ ...request, payeeName: 'Evil&pa=thief@ybl' });
    expect(link).toContain('pn=Evil%26pa%3Dthief@ybl');
    expect(link.match(/[?&]pa=/g)).toHaveLength(1);
  });

  it('refuses an invalid UPI id or reference', () => {
    expect(() => buildUpiLink({ ...request, vpa: 'not-a-vpa' })).toThrow(RangeError);
    expect(() => buildUpiLink({ ...request, reference: 'pay_with_underscore' })).toThrow(
      RangeError,
    );
    expect(() => buildUpiLink({ ...request, reference: 'x'.repeat(36) })).toThrow(RangeError);
  });

  it('refuses a fractional amount', () => {
    expect(() => buildUpiLink({ ...request, amount: 499.5 })).toThrow(RangeError);
  });
});
