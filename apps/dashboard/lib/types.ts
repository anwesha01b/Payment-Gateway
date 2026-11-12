/** The API resources the dashboard shows. Field names match the API's JSON. */

export type Mode = 'test' | 'live';
export type PaymentStatus = 'created' | 'pending_verification' | 'captured' | 'failed' | 'expired';
export type OrderStatus = 'created' | 'attempted' | 'paid' | 'expired';
export type RefundStatus = 'pending' | 'processed' | 'failed';

export interface Payment {
  id: string;
  order_id: string;
  amount: number;
  amount_refunded: number;
  refund_status: 'partial' | 'full' | null;
  method: 'upi' | 'bank_transfer';
  status: PaymentStatus;
  utr: string | null;
  verification_source: string | null;
  failure_reason: string | null;
  created_at: string;
  captured_at: string | null;
}

export interface Order {
  id: string;
  amount: number;
  amount_paid: number;
  receipt: string | null;
  callback_url: string | null;
  status: OrderStatus;
  expires_at: string;
  created_at: string;
}

export interface Refund {
  id: string;
  payment_id: string;
  amount: number;
  status: RefundStatus;
  utr: string | null;
  created_at: string;
}

export interface ReceivingAccount {
  id: string;
  type: 'upi' | 'bank_account';
  label: string;
  payee_name: string;
  vpa: string | null;
  account_number_last4: string | null;
  ifsc: string | null;
  is_default: boolean;
  created_at: string;
}

export interface ApiKey {
  id: string;
  key_id: string;
  mode: Mode;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
}

export interface WebhookEndpoint {
  id: string;
  mode: Mode;
  url: string;
  events: string[];
  enabled: boolean;
  created_at: string;
}

export interface WebhookDelivery {
  id: string;
  event_id: string;
  event_type: string;
  status: 'pending' | 'succeeded' | 'failed';
  attempts: number;
  last_response_code: number | null;
  last_error: string | null;
  last_attempt_at: string | null;
  next_attempt_at: string | null;
  created_at: string;
}

interface Total {
  count: number;
  amount: number;
}

export interface Summary {
  window_days: number;
  captured: Total;
  pending_verification: Total;
  open_orders: Total;
  pending_refunds: Total;
}

export type MatchOutcome =
  'matched' | 'already_captured' | 'amount_mismatch' | 'ambiguous' | 'conflict' | 'unmatched';

export interface MatchResult {
  index: number;
  outcome: MatchOutcome;
  payment_id?: string;
  detail?: string;
}

export interface MatchResponse {
  results: MatchResult[];
  summary: Record<MatchOutcome, number>;
}
