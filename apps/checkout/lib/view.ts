import type { CheckoutSession, PaymentMethod } from './api';

/** Which screen the checkout shows. */
export type CheckoutView =
  /** The order is paid. */
  | 'paid'
  /** The customer reported paying; the merchant has not confirmed yet. */
  | 'verifying'
  /** The deadline passed without payment. */
  | 'expired'
  /** A live order whose merchant has no account to be paid into. */
  | 'unavailable'
  /** The customer still has to pay. */
  | 'paying';

export function deriveView(session: CheckoutSession): CheckoutView {
  if (session.order.status === 'paid') {
    return 'paid';
  }
  // Checked before expiry: a customer who paid in time must not be told they were too late.
  if (session.payment?.status === 'pending_verification') {
    return 'verifying';
  }
  if (session.order.status === 'expired') {
    return 'expired';
  }
  return session.methods.length === 0 ? 'unavailable' : 'paying';
}

/** The method to show first: the one already in progress, else the first on offer. */
export function initialMethod(session: CheckoutSession): PaymentMethod | null {
  const inProgress = session.payment?.status === 'created' ? session.payment.method : null;
  if (inProgress && session.methods.includes(inProgress)) {
    return inProgress;
  }
  return session.methods[0] ?? null;
}

/** True when the page has no usable payment attempt for the chosen method and must ask for one. */
export function needsPayment(session: CheckoutSession, method: PaymentMethod): boolean {
  const { payment } = session;
  return !payment || payment.method !== method || payment.status !== 'created';
}

const UTR = /^[A-Z0-9]{10,22}$/;

/** Tidies what the customer typed. Returns null if it cannot be a bank reference. */
export function normalizeUtr(input: string): string | null {
  const utr = input.replace(/[\s-]/g, '').toUpperCase();
  return UTR.test(utr) ? utr : null;
}

/** Time left as `m:ss`, or `h:mm:ss` beyond an hour. Never negative. */
export function formatTimeLeft(expiresAt: string, now: number): string {
  const seconds = Math.max(0, Math.floor((new Date(expiresAt).getTime() - now) / 1000));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const pad = (value: number) => String(value).padStart(2, '0');
  return hours > 0
    ? `${hours}:${pad(minutes)}:${pad(seconds % 60)}`
    : `${minutes}:${pad(seconds % 60)}`;
}

/** The merchant's return address with the outcome attached, for them to look up. */
export function buildReturnUrl(session: CheckoutSession): string | null {
  if (!session.order.callback_url) {
    return null;
  }
  const url = new URL(session.order.callback_url);
  url.searchParams.set('order_id', session.order.id);
  if (session.payment) {
    url.searchParams.set('payment_id', session.payment.id);
  }
  url.searchParams.set('status', session.order.status);
  return url.toString();
}
