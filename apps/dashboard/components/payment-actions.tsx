'use client';

import { formatAmount, parseMajorUnits, toMajorUnitString } from '@paygate/shared';
import { type FormEvent, useState } from 'react';
import { api } from '@/lib/api';
import { useAction } from '@/lib/hooks';
import type { Payment } from '@/lib/types';
import { Button, Dialog, ErrorNote, Field } from './ui';

type ActionKind = 'confirm' | 'reject' | 'refund';

/**
 * The buttons a merchant can press on a payment, and the dialogs they open.
 * Which buttons appear depends on where the payment is in its life.
 */
export function PaymentActions({
  payment,
  onChanged,
}: {
  payment: Payment;
  onChanged: () => void;
}) {
  const [open, setOpen] = useState<ActionKind | null>(null);
  const close = () => setOpen(null);
  const done = () => {
    close();
    onChanged();
  };

  const refundable = payment.amount - payment.amount_refunded;
  const captured = payment.status === 'captured';

  return (
    <div className="flex justify-end gap-1">
      {!captured && (
        <Button variant="link" onClick={() => setOpen('confirm')}>
          Mark received
        </Button>
      )}
      {payment.status === 'pending_verification' && (
        <Button variant="link" onClick={() => setOpen('reject')}>
          Not received
        </Button>
      )}
      {captured && refundable > 0 && (
        <Button variant="link" onClick={() => setOpen('refund')}>
          Refund
        </Button>
      )}

      <ConfirmDialog payment={payment} open={open === 'confirm'} onClose={close} onDone={done} />
      <RejectDialog payment={payment} open={open === 'reject'} onClose={close} onDone={done} />
      <RefundDialog
        payment={payment}
        refundable={refundable}
        open={open === 'refund'}
        onClose={close}
        onDone={done}
      />
    </div>
  );
}

interface DialogProps {
  payment: Payment;
  open: boolean;
  onClose: () => void;
  onDone: () => void;
}

function ConfirmDialog({ payment, open, onClose, onDone }: DialogProps) {
  const { busy, error, run } = useAction();
  const [utr, setUtr] = useState('');

  async function submit(event: FormEvent) {
    event.preventDefault();
    const body = utr.trim() ? { utr: utr.trim() } : {};
    const result = await run(() =>
      api(`/payments/${payment.id}/confirm`, { method: 'POST', body }),
    );
    if (result) {
      onDone();
    }
  }

  return (
    <Dialog title="Mark this payment as received?" open={open} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4 text-left">
        <p className="text-sm text-slate-600 dark:text-slate-300">
          Only do this once you have seen{' '}
          <strong className="text-slate-900 dark:text-white">{formatAmount(payment.amount)}</strong>{' '}
          arrive in your bank account. It marks the order as paid and cannot be undone.
        </p>
        {payment.utr ? (
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Reference given by the customer: <span className="font-mono">{payment.utr}</span>
          </p>
        ) : (
          <Field
            label="Bank reference number (optional)"
            value={utr}
            onChange={(event) => setUtr(event.target.value)}
            placeholder="412345678901"
            hint="The UTR shown against this credit in your bank statement."
          />
        )}
        <ErrorNote>{error}</ErrorNote>
        <DialogButtons busy={busy} onClose={onClose} submitLabel="Yes, I received it" />
      </form>
    </Dialog>
  );
}

function RejectDialog({ payment, open, onClose, onDone }: DialogProps) {
  const { busy, error, run } = useAction();
  const [reason, setReason] = useState('');

  async function submit(event: FormEvent) {
    event.preventDefault();
    const body = reason.trim() ? { reason: reason.trim() } : {};
    const result = await run(() => api(`/payments/${payment.id}/reject`, { method: 'POST', body }));
    if (result) {
      onDone();
    }
  }

  return (
    <Dialog title="Payment not received?" open={open} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4 text-left">
        <p className="text-sm text-slate-600 dark:text-slate-300">
          The customer gave reference <span className="font-mono">{payment.utr}</span>, but you
          cannot find {formatAmount(payment.amount)} in your account. The customer will be told and
          can try again. If the money turns up later, you can still mark it as received.
        </p>
        <Field
          label="Note for the customer (optional)"
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          maxLength={200}
          placeholder="We could not find this payment in our account"
        />
        <ErrorNote>{error}</ErrorNote>
        <DialogButtons busy={busy} onClose={onClose} submitLabel="Mark as not received" danger />
      </form>
    </Dialog>
  );
}

function RefundDialog({
  payment,
  refundable,
  open,
  onClose,
  onDone,
}: DialogProps & { refundable: number }) {
  const { busy, error, run } = useAction();
  const [amount, setAmount] = useState(toMajorUnitString(refundable));
  const [utr, setUtr] = useState('');
  const paise = parseMajorUnits(amount);
  const valid = paise !== null && paise > 0 && paise <= refundable;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!valid) {
      return;
    }
    const body = { amount: paise, ...(utr.trim() ? { utr: utr.trim() } : {}) };
    const result = await run(() =>
      api(`/payments/${payment.id}/refunds`, { method: 'POST', body }),
    );
    if (result) {
      onDone();
    }
  }

  return (
    <Dialog title="Record a refund" open={open} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4 text-left">
        <p className="text-sm text-slate-600 dark:text-slate-300">
          PayGate never holds your money, so it cannot send a refund. Send it from your own bank,
          and record it here so your records and your customer stay up to date.
        </p>
        <Field
          label="Amount to refund (₹)"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          inputMode="decimal"
          hint={`Up to ${formatAmount(refundable)} can be refunded.`}
          aria-invalid={!valid}
        />
        <Field
          label="Bank reference of the refund (optional)"
          value={utr}
          onChange={(event) => setUtr(event.target.value)}
          hint="Fill this in if you have already sent it. Otherwise the refund is listed as to send."
        />
        <ErrorNote>{error}</ErrorNote>
        <DialogButtons busy={busy || !valid} onClose={onClose} submitLabel="Record refund" />
      </form>
    </Dialog>
  );
}

export function DialogButtons({
  busy,
  onClose,
  submitLabel,
  danger = false,
}: {
  busy: boolean;
  onClose: () => void;
  submitLabel: string;
  danger?: boolean;
}) {
  return (
    <div className="flex justify-end gap-2 pt-1">
      <Button variant="secondary" onClick={onClose}>
        Cancel
      </Button>
      <Button type="submit" variant={danger ? 'danger' : 'primary'} disabled={busy}>
        {submitLabel}
      </Button>
    </div>
  );
}
