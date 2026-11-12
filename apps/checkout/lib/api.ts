const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3000').replace(/\/$/, '');

export type PaymentMethod = 'upi' | 'bank_transfer';
export type OrderStatus = 'created' | 'attempted' | 'paid' | 'expired';
export type PaymentStatus = 'created' | 'pending_verification' | 'captured' | 'failed' | 'expired';

interface InstructionsBase {
  payee_name: string;
  reference: string;
  expires_at: string;
  sandbox: boolean;
}

export interface UpiInstructions extends InstructionsBase {
  type: 'upi_payment';
  payee_vpa: string;
  upi_link: string;
  qr_image: string;
}

export interface BankTransferInstructions extends InstructionsBase {
  type: 'bank_transfer';
  account_number: string;
  ifsc: string;
}

export interface CheckoutPayment {
  id: string;
  method: PaymentMethod;
  status: PaymentStatus;
  utr: string | null;
  failure_reason: string | null;
  instructions: UpiInstructions | BankTransferInstructions | null;
}

/** Everything the checkout page knows about an order. Mirrors the API's response. */
export interface CheckoutSession {
  order: {
    id: string;
    amount: number;
    currency: 'INR';
    receipt: string | null;
    status: OrderStatus;
    expires_at: string;
    callback_url: string | null;
  };
  merchant: { name: string };
  mode: 'test' | 'live';
  methods: PaymentMethod[];
  payment: CheckoutPayment | null;
}

/** A failed API call, carrying the message the API wrote for the customer. */
export class CheckoutApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly field?: string,
  ) {
    super(message);
    this.name = 'CheckoutApiError';
  }
}

async function call(path: string, body?: object): Promise<CheckoutSession> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}/v1/checkout/orders/${path}`, {
      method: body ? 'POST' : 'GET',
      headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    });
  } catch {
    throw new CheckoutApiError(0, 'Could not reach the payment service. Check your connection.');
  }

  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new CheckoutApiError(
      response.status,
      payload?.error?.description ?? 'Something went wrong. Please try again.',
      payload?.error?.field,
    );
  }
  return payload as CheckoutSession;
}

export const checkoutApi = {
  /** @param paymentId The attempt currently on screen, so the answer keeps following it. */
  getSession: (orderId: string, paymentId?: string) =>
    call(paymentId ? `${orderId}?payment_id=${encodeURIComponent(paymentId)}` : orderId),

  startPayment: (orderId: string, method: PaymentMethod) => call(`${orderId}/payments`, { method }),

  submitUtr: (orderId: string, paymentId: string, utr: string) =>
    call(`${orderId}/payments/${paymentId}/utr`, { utr }),

  simulate: (orderId: string, paymentId: string, outcome: 'success' | 'failure') =>
    call(`${orderId}/payments/${paymentId}/simulate`, { outcome }),
};
