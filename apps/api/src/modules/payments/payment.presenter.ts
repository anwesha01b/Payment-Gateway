import type {
  Payment,
  PaymentMethod,
  PaymentStatus,
  VerificationSource,
} from '../../generated/prisma/client.js';
import type { PaymentInstructions } from './payment-instructions.service.js';

export interface PaymentResponse {
  id: string;
  order_id: string;
  amount: number;
  amount_refunded: number;
  /** Null until a refund exists; then whether part or all of the payment was refunded. */
  refund_status: 'partial' | 'full' | null;
  currency: string;
  method: PaymentMethod;
  status: PaymentStatus;
  /** Bank reference number of the transfer, once known. */
  utr: string | null;
  /** How the gateway learned the money arrived. Null until captured. */
  verification_source: VerificationSource | null;
  failure_code: string | null;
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
    refund_status: refundStatus(payment),
    currency: payment.currency,
    method: payment.method,
    status: payment.status,
    utr: payment.utr,
    verification_source: payment.verificationSource,
    failure_code: payment.failureCode,
    failure_reason: payment.failureReason,
    created_at: payment.createdAt.toISOString(),
    captured_at: payment.capturedAt?.toISOString() ?? null,
  };
}

function refundStatus(payment: Payment): PaymentResponse['refund_status'] {
  if (payment.amountRefunded === 0) {
    return null;
  }
  return payment.amountRefunded >= payment.amount ? 'full' : 'partial';
}
