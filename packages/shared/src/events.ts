/**
 * Everything the gateway reports to a merchant. Each event is stored when the
 * change it describes is committed, and later delivered as a webhook.
 */
export const EventType = {
  /** The customer says they paid and gave a bank reference; not yet confirmed. */
  PaymentPendingVerification: 'payment.pending_verification',
  /** The money is confirmed to have reached the merchant's account. */
  PaymentCaptured: 'payment.captured',
  PaymentFailed: 'payment.failed',
  /** The order's deadline passed before the customer paid. */
  PaymentExpired: 'payment.expired',
  OrderPaid: 'order.paid',
  OrderExpired: 'order.expired',
  RefundCreated: 'refund.created',
  RefundProcessed: 'refund.processed',
  RefundFailed: 'refund.failed',
} as const;

export type EventType = (typeof EventType)[keyof typeof EventType];
