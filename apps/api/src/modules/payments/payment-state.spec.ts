import { ApiError } from '../../common/errors/api-error.js';
import { PaymentStatus } from '../../generated/prisma/client.js';
import { assertTransition, CAPTURABLE_STATUSES, canTransition } from './payment-state.js';

const { created, pending_verification, captured, failed, expired } = PaymentStatus;

describe('payment state rules', () => {
  it.each([
    [created, pending_verification],
    [created, captured],
    [created, failed],
    [created, expired],
    [pending_verification, pending_verification],
    [pending_verification, captured],
    [pending_verification, failed],
    [pending_verification, expired],
    // Money that arrives late still counts.
    [failed, captured],
    [expired, captured],
  ])('allows %s -> %s', (from, to) => {
    expect(canTransition(from, to)).toBe(true);
  });

  it('treats captured as final', () => {
    for (const to of Object.values(PaymentStatus)) {
      expect(canTransition(captured, to)).toBe(false);
    }
  });

  it.each([
    [failed, pending_verification],
    [failed, created],
    [expired, pending_verification],
    [expired, failed],
    [pending_verification, created],
    [created, created],
  ])('refuses %s -> %s', (from, to) => {
    expect(canTransition(from, to)).toBe(false);
  });

  it('explains a refused change as a conflict', () => {
    expect(() => assertTransition(captured, failed)).toThrow(ApiError);
    expect(() => assertTransition(captured, failed)).toThrow(/already captured/);
    expect(() => assertTransition(created, captured)).not.toThrow();
  });

  it('lists every status that can still be captured', () => {
    expect([...CAPTURABLE_STATUSES].sort()).toEqual(
      [created, pending_verification, failed, expired].sort(),
    );
  });
});
