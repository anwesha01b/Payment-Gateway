import { describe, expect, it } from 'vitest';
import type { CheckoutPayment, CheckoutSession } from './api';
import {
  buildReturnUrl,
  deriveView,
  formatTimeLeft,
  initialMethod,
  needsPayment,
  normalizeUtr,
} from './view';

function session(overrides: {
  order?: Partial<CheckoutSession['order']>;
  payment?: Partial<CheckoutPayment> | null;
  methods?: CheckoutSession['methods'];
}): CheckoutSession {
  return {
    order: {
      id: 'order_9A33XWu170gUtm8k',
      amount: 49950,
      currency: 'INR',
      receipt: null,
      status: 'attempted',
      expires_at: '2026-11-12T10:30:00.000Z',
      callback_url: null,
      ...overrides.order,
    },
    merchant: { name: 'Asha Textiles' },
    mode: 'live',
    methods: overrides.methods ?? ['upi', 'bank_transfer'],
    payment:
      overrides.payment === null || overrides.payment === undefined
        ? null
        : {
            id: 'pay_DiK5fsrMrlpP7rMh',
            method: 'upi',
            status: 'created',
            utr: null,
            failure_reason: null,
            instructions: null,
            ...overrides.payment,
          },
  };
}

describe('deriveView', () => {
  it('asks the customer to pay while the order is open', () => {
    expect(deriveView(session({}))).toBe('paying');
    expect(deriveView(session({ payment: { status: 'created' } }))).toBe('paying');
  });

  it('lets the customer try again after a failed attempt', () => {
    expect(deriveView(session({ payment: { status: 'failed' } }))).toBe('paying');
  });

  it('waits for the merchant once the customer has reported paying', () => {
    expect(deriveView(session({ payment: { status: 'pending_verification' } }))).toBe('verifying');
  });

  it('keeps waiting even after the deadline, rather than telling a payer they were too late', () => {
    const late = session({
      order: { status: 'expired' },
      payment: { status: 'pending_verification' },
    });
    expect(deriveView(late)).toBe('verifying');
  });

  it('shows success whenever the order is paid', () => {
    expect(
      deriveView(session({ order: { status: 'paid' }, payment: { status: 'captured' } })),
    ).toBe('paid');
  });

  it('shows expiry for an unpaid order past its deadline', () => {
    expect(deriveView(session({ order: { status: 'expired' } }))).toBe('expired');
    expect(
      deriveView(session({ order: { status: 'expired' }, payment: { status: 'expired' } })),
    ).toBe('expired');
  });

  it('says so when the merchant cannot be paid at all', () => {
    expect(deriveView(session({ methods: [] }))).toBe('unavailable');
  });
});

describe('initialMethod', () => {
  it('resumes the method already in progress', () => {
    expect(initialMethod(session({ payment: { method: 'bank_transfer' } }))).toBe('bank_transfer');
  });

  it('otherwise starts with the first method on offer', () => {
    expect(initialMethod(session({}))).toBe('upi');
    expect(initialMethod(session({ payment: { method: 'bank_transfer', status: 'failed' } }))).toBe(
      'upi',
    );
    expect(initialMethod(session({ methods: ['bank_transfer'] }))).toBe('bank_transfer');
  });

  it('ignores an in-progress method that is no longer offered', () => {
    expect(initialMethod(session({ methods: ['upi'], payment: { method: 'bank_transfer' } }))).toBe(
      'upi',
    );
  });

  it('is null when nothing is offered', () => {
    expect(initialMethod(session({ methods: [] }))).toBeNull();
  });
});

describe('needsPayment', () => {
  it('is false while an open attempt for the chosen method is on screen', () => {
    expect(needsPayment(session({ payment: { method: 'upi' } }), 'upi')).toBe(false);
  });

  it('is true with no attempt, another method’s attempt, or a finished one', () => {
    expect(needsPayment(session({}), 'upi')).toBe(true);
    expect(needsPayment(session({ payment: { method: 'bank_transfer' } }), 'upi')).toBe(true);
    expect(needsPayment(session({ payment: { status: 'failed' } }), 'upi')).toBe(true);
  });
});

describe('normalizeUtr', () => {
  it.each([
    ['412345678901', '412345678901'],
    [' 4123 4567 8901 ', '412345678901'],
    ['hdfcn-5202611-1100', 'HDFCN52026111100'],
  ])('accepts %j as %s', (input, expected) => {
    expect(normalizeUtr(input)).toBe(expected);
  });

  it.each(['', '12345', 'ref#4123456789', 'x'.repeat(23)])('rejects %j', (input) => {
    expect(normalizeUtr(input)).toBeNull();
  });
});

describe('formatTimeLeft', () => {
  const expiresAt = '2026-11-12T10:30:00.000Z';
  const before = (seconds: number) => new Date(expiresAt).getTime() - seconds * 1000;

  it.each([
    [29 * 60 + 5, '29:05'],
    [59, '0:59'],
    [0, '0:00'],
    [3600 + 61, '1:01:01'],
  ])('shows %i seconds as %s', (seconds, expected) => {
    expect(formatTimeLeft(expiresAt, before(seconds))).toBe(expected);
  });

  it('never goes below zero', () => {
    expect(formatTimeLeft(expiresAt, before(-500))).toBe('0:00');
  });
});

describe('buildReturnUrl', () => {
  it('is null when the merchant gave no return address', () => {
    expect(buildReturnUrl(session({}))).toBeNull();
  });

  it('adds the outcome and keeps the merchant’s own parameters', () => {
    const paid = session({
      order: { status: 'paid', callback_url: 'https://shop.example/thanks?cart=7' },
      payment: { status: 'captured' },
    });
    expect(buildReturnUrl(paid)).toBe(
      'https://shop.example/thanks?cart=7&order_id=order_9A33XWu170gUtm8k&payment_id=pay_DiK5fsrMrlpP7rMh&status=paid',
    );
  });
});
