import type { Payment, PaymentMethod, PaymentStatus } from '../../generated/prisma/client.js';
import type { PaymentInstructions } from './payment-instructions.service.js';

export interface PaymentResponse {
  id: string;
  order_id: string;
  amount: number;
  amount_refunded: number;
  currency: string;
  method: PaymentMethod;
  status: PaymentStatus;
  /** Bank reference number of the transfer, once known. */
  utr: string | null;
  failure_reason: string | null;
  created_at: string;
  captured_at: string | null;
}

export interface PaymentDetailResponse extends PaymentResponse {
  /** How the customer pays. Null once the payment no longer awaits the customer. */
  instructions: PaymentInstructions | null;
}

export function presentPayment(payment: Payment): PaymentResponse {
  return {
    id: payment.id,
    order_id: payment.orderId,
    amount: payment.amount,
    amount_refunded: payment.amountRefunded,
    currency: payment.currency,
    method: payment.method,
    status: payment.status,
    utr: payment.utr,
    failure_reason: payment.failureReason,
    created_at: payment.createdAt.toISOString(),
    captured_at: payment.capturedAt?.toISOString() ?? null,
  };
}
