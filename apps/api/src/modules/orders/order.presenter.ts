import { type Order, OrderStatus } from '../../generated/prisma/client.js';

export interface OrderResponse {
  id: string;
  amount: number;
  amount_paid: number;
  amount_due: number;
  currency: string;
  receipt: string | null;
  callback_url: string | null;
  status: OrderStatus;
  notes: Record<string, string>;
  expires_at: string;
  created_at: string;
}

/** True once the payment window has closed without the order being paid. */
export function hasExpired(order: Pick<Order, 'status' | 'expiresAt'>, now = new Date()): boolean {
  if (order.status === OrderStatus.paid) {
    return false;
  }
  return order.status === OrderStatus.expired || order.expiresAt <= now;
}

export function presentOrder(order: Order): OrderResponse {
  return {
    id: order.id,
    amount: order.amount,
    amount_paid: order.amountPaid,
    amount_due: order.amount - order.amountPaid,
    currency: order.currency,
    receipt: order.receipt,
    callback_url: order.callbackUrl,
    // Reported as expired from the moment the deadline passes, without waiting
    // for the stored status to be updated.
    status: hasExpired(order) ? OrderStatus.expired : order.status,
    notes: (order.notes ?? {}) as Record<string, string>,
    expires_at: order.expiresAt.toISOString(),
    created_at: order.createdAt.toISOString(),
  };
}
