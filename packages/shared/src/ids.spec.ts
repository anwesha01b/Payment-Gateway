import { describe, expect, it } from 'vitest';
import { generateId, hasIdPrefix, IdPrefix, randomToken } from './ids.js';

describe('randomToken', () => {
  it('returns a base62 string of the requested length', () => {
    expect(randomToken(40)).toMatch(/^[0-9A-Za-z]{40}$/);
  });

  it('does not repeat', () => {
    const tokens = new Set(Array.from({ length: 1000 }, () => randomToken(16)));
    expect(tokens.size).toBe(1000);
  });
});

describe('generateId', () => {
  it('prefixes the id with the resource type', () => {
    expect(generateId(IdPrefix.Order)).toMatch(/^order_[0-9A-Za-z]{16}$/);
  });
});

describe('hasIdPrefix', () => {
  it('accepts an id of the matching resource type', () => {
    expect(hasIdPrefix(generateId(IdPrefix.Payment), IdPrefix.Payment)).toBe(true);
  });

  it('rejects another resource type and malformed ids', () => {
    expect(hasIdPrefix(generateId(IdPrefix.Order), IdPrefix.Payment)).toBe(false);
    expect(hasIdPrefix('pay_short', IdPrefix.Payment)).toBe(false);
    expect(hasIdPrefix('pay_abc$efghijklmnop', IdPrefix.Payment)).toBe(false);
  });
});
