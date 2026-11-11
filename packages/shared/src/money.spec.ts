import { describe, expect, it } from 'vitest';
import { formatAmount, isValidAmount, MAX_AMOUNT, MIN_AMOUNT, toMajorUnitString } from './money.js';

describe('isValidAmount', () => {
  it('accepts integers within the allowed range', () => {
    expect(isValidAmount(MIN_AMOUNT)).toBe(true);
    expect(isValidAmount(49950)).toBe(true);
    expect(isValidAmount(MAX_AMOUNT)).toBe(true);
  });

  it.each([0, -100, MIN_AMOUNT - 1, MAX_AMOUNT + 1, 499.5, Number.NaN, '500', null, undefined])(
    'rejects %s',
    (value) => {
      expect(isValidAmount(value)).toBe(false);
    },
  );
});

describe('toMajorUnitString', () => {
  it.each([
    [49950, '499.50'],
    [100, '1.00'],
    [5, '0.05'],
    [0, '0.00'],
    [-250, '-2.50'],
    [1_000_000_000, '10000000.00'],
  ])('converts %i paise to %s', (amount, expected) => {
    expect(toMajorUnitString(amount)).toBe(expected);
  });

  it('refuses fractional paise', () => {
    expect(() => toMajorUnitString(10.5)).toThrow(RangeError);
  });
});

describe('formatAmount', () => {
  it('formats with the rupee symbol and Indian digit grouping', () => {
    expect(formatAmount(12345050)).toBe('₹1,23,450.50');
  });
});
