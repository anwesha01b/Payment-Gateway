import type { Refund, RefundStatus } from '../../generated/prisma/client.js';

export interface RefundResponse {
  id: string;
  payment_id: string;
  amount: number;
  currency: string;
  status: RefundStatus;
  /** Bank reference of the transfer that returned the money, once sent. */
  utr: string | null;
  notes: Record<string, string>;
  created_at: string;
}

export function presentRefund(refund: Refund): RefundResponse {
  return {
    id: refund.id,
    payment_id: refund.paymentId,
    amount: refund.amount,
    currency: refund.currency,
    status: refund.status,
    utr: refund.utr,
    notes: (refund.notes ?? {}) as Record<string, string>,
    created_at: refund.createdAt.toISOString(),
  };
}
