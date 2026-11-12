export type Tone = 'neutral' | 'good' | 'waiting' | 'bad';

const dateTime = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  hour: 'numeric',
  minute: '2-digit',
});

export function formatDateTime(iso: string | null): string {
  return iso ? dateTime.format(new Date(iso)) : '—';
}

/** How each status is worded and coloured, in one place so every page agrees. */
const STATUS: Record<string, { label: string; tone: Tone }> = {
  // Payments
  created: { label: 'Awaiting payment', tone: 'neutral' },
  pending_verification: { label: 'Needs checking', tone: 'waiting' },
  captured: { label: 'Received', tone: 'good' },
  failed: { label: 'Failed', tone: 'bad' },
  expired: { label: 'Expired', tone: 'neutral' },
  // Orders
  attempted: { label: 'In progress', tone: 'neutral' },
  paid: { label: 'Paid', tone: 'good' },
  // Refunds
  pending: { label: 'To send', tone: 'waiting' },
  processed: { label: 'Sent', tone: 'good' },
  // Webhook deliveries
  succeeded: { label: 'Delivered', tone: 'good' },
};

export function describeStatus(status: string): { label: string; tone: Tone } {
  return STATUS[status] ?? { label: status, tone: 'neutral' };
}

/** Refund and webhook lists reuse "pending" and "failed" with their own wording. */
export function describeDeliveryStatus(status: string): { label: string; tone: Tone } {
  if (status === 'pending') {
    return { label: 'Retrying', tone: 'waiting' };
  }
  return describeStatus(status);
}

export function describeRefundStatus(status: string): { label: string; tone: Tone } {
  if (status === 'failed') {
    return { label: 'Cancelled', tone: 'neutral' };
  }
  return describeStatus(status);
}

export const METHOD_LABEL: Record<string, string> = {
  upi: 'UPI',
  bank_transfer: 'Bank transfer',
};
