/** The resources the PayGate API returns. Amounts are always integers in paise. */

export type Mode = 'test' | 'live';
export type PaymentMethod = 'upi' | 'bank_transfer';
export type OrderStatus = 'created' | 'attempted' | 'paid' | 'expired';
export type PaymentStatus = 'created' | 'pending_verification' | 'captured' | 'failed' | 'expired';
export type RefundStatus = 'pending' | 'processed' | 'failed';

/** One page of a list, newest first. */
export interface Page<Item> {
  items: Item[];
  /** True if more items exist after the last one here. */
  has_more: boolean;
}

export interface ListParams {
  /** Items per page, 1 to 100. Defaults to 10. */
  limit?: number;
  /** Id of the last item of the previous page. */
  starting_after?: string;
}

export interface Account {
  merchant_id: string;
  name: string;
  mode: Mode;
}

export interface Order {
  id: string;
  amount: number;
  amount_paid: number;
  amount_due: number;
  currency: 'INR';
  receipt: string | null;
  callback_url: string | null;
  status: OrderStatus;
  notes: Record<string, string>;
  expires_at: string;
  created_at: string;
}

export interface OrderCreateParams {
  /** Amount in paise, e.g. 49950 for ₹499.50. */
  amount: number;
  /** Your own reference for the order, such as an invoice number. */
  receipt?: string;
  /** Where the hosted checkout sends the customer after they pay. */
  callback_url?: string;
  notes?: Record<string, string>;
  /** Seconds until the order expires. Defaults to 1800 (30 minutes). */
  expires_in?: number;
}

interface InstructionsBase {
  payee_name: string;
  /** Identifies the payment in both sides' bank records. */
  reference: string;
  expires_at: string;
  /** True for test payments: the payee is not real. */
  sandbox: boolean;
}

export interface UpiInstructions extends InstructionsBase {
  type: 'upi_payment';
  payee_vpa: string;
  /** Opens the customer's UPI app with the payment filled in. */
  upi_link: string;
  /** The same link as a QR code, usable directly as an image `src`. */
  qr_image: string;
}

export interface BankTransferInstructions extends InstructionsBase {
  type: 'bank_transfer';
  account_number: string;
  ifsc: string;
}

export type PaymentInstructions = UpiInstructions | BankTransferInstructions;

export interface PaymentSummary {
  id: string;
  order_id: string;
  amount: number;
  amount_refunded: number;
  refund_status: 'partial' | 'full' | null;
  currency: 'INR';
  method: PaymentMethod;
  status: PaymentStatus;
  /** Bank reference number of the transfer, once known. */
  utr: string | null;
  verification_source: string | null;
  failure_code: string | null;
  failure_reason: string | null;
  created_at: string;
  captured_at: string | null;
}

export interface Payment extends PaymentSummary {
  /** How the customer pays. Null once the payment no longer awaits them. */
  instructions: PaymentInstructions | null;
}

export interface Refund {
  id: string;
  payment_id: string;
  amount: number;
  currency: 'INR';
  status: RefundStatus;
  utr: string | null;
  notes: Record<string, string>;
  created_at: string;
}

export interface RefundCreateParams {
  /** Paise to refund. Omit to refund everything not yet refunded. */
  amount?: number;
  /** Bank reference of the refund transfer, if you have already sent it. */
  utr?: string;
  notes?: Record<string, string>;
}

/** One credit line from your bank statement. Give a `utr`, a `description`, or both. */
export interface StatementEntry {
  amount: number;
  utr?: string;
  description?: string;
}

export type MatchOutcome =
  'matched' | 'already_captured' | 'amount_mismatch' | 'ambiguous' | 'conflict' | 'unmatched';

export interface MatchResponse {
  results: Array<{ index: number; outcome: MatchOutcome; payment_id?: string; detail?: string }>;
  summary: Record<MatchOutcome, number>;
}

export type EventType =
  | 'payment.pending_verification'
  | 'payment.captured'
  | 'payment.failed'
  | 'payment.expired'
  | 'order.paid'
  | 'order.expired'
  | 'refund.created'
  | 'refund.processed'
  | 'refund.failed';

/** Something that happened on your account, as listed by the events API. */
export interface Event<Data = unknown> {
  id: string;
  type: EventType;
  created_at: string;
  data: Data;
}

/** An event as delivered to your webhook endpoint. */
export interface WebhookEvent<Data = unknown> extends Event<Data> {
  mode: Mode;
}
