'use client';

import { formatAmount } from '@paygate/shared';
import { type FormEvent, useState } from 'react';
import type {
  BankTransferInstructions,
  CheckoutSession,
  PaymentMethod,
  UpiInstructions,
} from '@/lib/api';
import type { Checkout } from '@/lib/use-checkout';
import { normalizeUtr } from '@/lib/view';
import { Button, CopyRow, Notice } from './ui';

const METHOD_LABEL: Record<PaymentMethod, string> = {
  upi: 'UPI',
  bank_transfer: 'Bank transfer',
};

/** The screen where the customer chooses how to pay, pays, and reports having paid. */
export function PayPanel({ checkout, session }: { checkout: Checkout; session: CheckoutSession }) {
  const { method, selectMethod, busy } = checkout;
  // Instructions belong to one method; while switching, the old ones must not show.
  const instructions =
    session.payment?.method === method ? (session.payment.instructions ?? null) : null;

  return (
    <div className="space-y-5">
      {session.methods.length > 1 && (
        <div
          role="tablist"
          aria-label="Payment method"
          className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800"
        >
          {session.methods.map((option) => (
            <button
              key={option}
              type="button"
              role="tab"
              aria-selected={option === method}
              onClick={() => selectMethod(option)}
              className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-indigo-600 ${
                option === method
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-950 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              {METHOD_LABEL[option]}
            </button>
          ))}
        </div>
      )}

      {checkout.notice && <Notice tone="warning">{checkout.notice}</Notice>}

      {instructions?.type === 'upi_payment' && (
        <UpiInstructionsView instructions={instructions} amount={session.order.amount} />
      )}
      {instructions?.type === 'bank_transfer' && (
        <BankInstructionsView instructions={instructions} amount={session.order.amount} />
      )}
      {!instructions && !checkout.actionError && (
        <p className="py-10 text-center text-sm text-slate-500" role="status">
          Preparing your payment…
        </p>
      )}

      {checkout.actionError && <Notice tone="error">{checkout.actionError}</Notice>}

      {instructions && (
        <UtrForm
          merchant={session.merchant.name}
          method={instructions.type === 'upi_payment' ? 'upi' : 'bank_transfer'}
          busy={busy}
          onSubmit={checkout.submitUtr}
        />
      )}
    </div>
  );
}

function UpiInstructionsView({
  instructions,
  amount,
}: {
  instructions: UpiInstructions;
  amount: number;
}) {
  return (
    <section aria-label="Pay by UPI" className="space-y-4 text-center">
      <p className="text-sm text-slate-600 dark:text-slate-300">
        Scan with any UPI app to pay{' '}
        <strong className="text-slate-900 dark:text-white">{formatAmount(amount)}</strong>
      </p>
      {/* A QR code must stay dark-on-light to scan, so it keeps a white card in dark mode. */}
      <div className="mx-auto w-56 rounded-xl border border-slate-200 bg-white p-2">
        {/* eslint-disable-next-line @next/next/no-img-element -- a data URI needs no optimisation */}
        <img src={instructions.qr_image} alt="UPI QR code for this payment" className="w-full" />
      </div>
      <p className="text-xs text-slate-500 dark:text-slate-400">
        Paying <span className="font-medium">{instructions.payee_name}</span> ·{' '}
        <span className="font-mono">{instructions.payee_vpa}</span>
      </p>
      <a
        href={instructions.upi_link}
        className="hidden w-full items-center justify-center rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-indigo-600 pointer-coarse:inline-flex dark:border-slate-600 dark:text-slate-200"
      >
        Open a UPI app on this phone
      </a>
    </section>
  );
}

function BankInstructionsView({
  instructions,
  amount,
}: {
  instructions: BankTransferInstructions;
  amount: number;
}) {
  return (
    <section aria-label="Pay by bank transfer" className="space-y-3">
      <p className="text-sm text-slate-600 dark:text-slate-300">
        Send exactly{' '}
        <strong className="text-slate-900 dark:text-white">{formatAmount(amount)}</strong> by NEFT,
        IMPS or RTGS to this account.
      </p>
      <dl className="divide-y divide-slate-200 rounded-lg border border-slate-200 px-3 dark:divide-slate-700 dark:border-slate-700">
        <CopyRow label="Account holder" value={instructions.payee_name} />
        <CopyRow label="Account number" value={instructions.account_number} />
        <CopyRow label="IFSC" value={instructions.ifsc} />
        <CopyRow label="Remarks / reference" value={instructions.reference} />
      </dl>
      <p className="text-xs text-slate-500 dark:text-slate-400">
        Put the reference in the transfer’s remarks. It helps the merchant find your payment.
      </p>
    </section>
  );
}

function UtrForm({
  merchant,
  method,
  busy,
  onSubmit,
}: {
  merchant: string;
  method: PaymentMethod;
  busy: boolean;
  onSubmit: (utr: string) => Promise<void>;
}) {
  const [value, setValue] = useState('');
  const [invalid, setInvalid] = useState(false);
  const referenceName =
    method === 'upi' ? 'UPI reference number (UTR)' : 'bank reference number (UTR)';

  async function submit(event: FormEvent) {
    event.preventDefault();
    const utr = normalizeUtr(value);
    setInvalid(utr === null);
    if (utr) {
      await onSubmit(utr);
    }
  }

  return (
    <form
      onSubmit={submit}
      className="space-y-2 border-t border-slate-200 pt-5 dark:border-slate-700"
    >
      <label htmlFor="utr" className="block text-sm font-medium text-slate-900 dark:text-white">
        Paid? Enter the {referenceName}
      </label>
      <p id="utr-help" className="text-xs text-slate-500 dark:text-slate-400">
        {method === 'upi'
          ? 'The 12-digit number shown in your UPI app after paying.'
          : 'The reference your bank shows once the transfer is sent.'}{' '}
        {merchant} uses it to confirm your payment.
      </p>
      <input
        id="utr"
        name="utr"
        value={value}
        onChange={(event) => setValue(event.target.value)}
        inputMode={method === 'upi' ? 'numeric' : 'text'}
        autoComplete="off"
        placeholder={method === 'upi' ? '412345678901' : 'HDFCN52026111100'}
        aria-describedby="utr-help"
        aria-invalid={invalid}
        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-600 focus:outline-none focus:ring-1 focus:ring-indigo-600 dark:border-slate-600 dark:bg-slate-900 dark:text-white"
      />
      {invalid && (
        <Notice tone="error">
          That does not look right. It should be 10 to 22 letters or digits.
        </Notice>
      )}
      <Button type="submit" disabled={busy || value.trim() === ''}>
        {busy ? 'Submitting…' : 'I have paid'}
      </Button>
    </form>
  );
}
