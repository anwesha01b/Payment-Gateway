import { ApiError } from '../../common/errors/api-error.js';
import { PaymentStatus } from '../../generated/prisma/client.js';

const { created, pending_verification, captured, failed, expired } = PaymentStatus;

/**
 * Every allowed change of payment status. Anything not listed is refused.
 *
 * `captured` is the only final state. A failed or expired payment can still
 * become captured, because the money arriving in the merchant's account is the
 * truth and outranks an earlier rejection or a missed deadline.
 */
const TRANSITIONS: Record<PaymentStatus, readonly PaymentStatus[]> = {
  [created]: [pending_verification, captured, failed, expired],
  // To itself: the customer may correct a mistyped bank reference.
  [pending_verification]: [pending_verification, captured, failed, expired],
  [failed]: [captured],
  [expired]: [captured],
  [captured]: [],
};

const DESCRIPTION: Record<PaymentStatus, string> = {
  [created]: 'awaiting payment',
  [pending_verification]: 'awaiting verification',
  [captured]: 'already captured',
  [failed]: 'failed',
  [expired]: 'expired',
};

export function canTransition(from: PaymentStatus, to: PaymentStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

export function assertTransition(from: PaymentStatus, to: PaymentStatus): void {
  if (!canTransition(from, to)) {
    throw ApiError.conflict(`This payment is ${DESCRIPTION[from]}, so it cannot be marked ${to}`);
  }
}

/** A payment that can still be confirmed as paid. */
export const CAPTURABLE_STATUSES = Object.values(PaymentStatus).filter((status) =>
  canTransition(status, captured),
);
