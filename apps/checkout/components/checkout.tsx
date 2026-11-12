'use client';

import { formatAmount } from '@paygate/shared';
import { type ReactNode, useEffect } from 'react';
import type { CheckoutSession } from '@/lib/api';
import { type Checkout as CheckoutState, useCheckout } from '@/lib/use-checkout';
import { buildReturnUrl, type CheckoutView } from '@/lib/view';
import { PayPanel } from './pay-panel';
import { Button, Countdown, Notice, StatusIcon } from './ui';

const REDIRECT_DELAY_MS = 5000;

/** Tells the page that embedded this checkout (through checkout.js) what happened. */
function notifyParent(message: { type: 'status' | 'close'; [key: string]: unknown }) {
  if (window.parent !== window) {
    // Sent to any origin: the checkout cannot know which site embedded it, and the
    // message holds only ids and a status. Merchants confirm payment on their server.
    window.parent.postMessage({ source: 'paygate', ...message }, '*');
  }
}

export function Checkout({ orderId, embedded }: { orderId: string; embedded: boolean }) {
  const checkout = useCheckout(orderId);
  const { session, view } = checkout;
  const paymentId = session?.payment?.id;

  useEffect(() => {
    if (view) {
      notifyParent({ type: 'status', status: view, order_id: orderId, payment_id: paymentId });
    }
  }, [view, orderId, paymentId]);

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-4 py-6">
      <div className="relative rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-950">
        {embedded && (
          <button
            type="button"
            aria-label="Close"
            onClick={() => notifyParent({ type: 'close' })}
            className="absolute top-3 right-3 rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-indigo-600 dark:hover:bg-slate-800"
          >
            <svg
              viewBox="0 0 24 24"
              className="h-5 w-5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
            >
              <path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" />
            </svg>
          </button>
        )}
        <Body checkout={checkout} embedded={embedded} />
      </div>
      <p className="mt-4 text-center text-xs text-slate-400">
        Paid directly to the merchant’s bank account · Powered by PayGate
      </p>
    </main>
  );
}

function Body({ checkout, embedded }: { checkout: CheckoutState; embedded: boolean }) {
  const { session, view, loadError } = checkout;

  if (loadError) {
    return (
      <Result
        icon="stopped"
        title={
          loadError.status === 404
            ? 'This payment link is not valid'
            : 'Could not load this payment'
        }
      >
        {loadError.status === 404
          ? 'Check the link, or ask the merchant for a new one.'
          : loadError.message}
      </Result>
    );
  }
  if (!session || !view) {
    return (
      <p className="p-12 text-center text-sm text-slate-500" role="status">
        Loading…
      </p>
    );
  }

  return (
    <>
      {session.mode === 'test' && (
        <div className="rounded-t-2xl bg-amber-100 px-4 py-1.5 text-center text-xs font-medium text-amber-900 dark:bg-amber-950 dark:text-amber-200">
          Test mode: no real money moves
        </div>
      )}
      <Summary session={session} view={view} />
      <div className="p-5">
        <Screen checkout={checkout} session={session} view={view} embedded={embedded} />
        {session.mode === 'test' && (view === 'paying' || view === 'verifying') && (
          <TestTools checkout={checkout} />
        )}
      </div>
    </>
  );
}

function Summary({ session, view }: { session: CheckoutSession; view: CheckoutView }) {
  return (
    <header className="border-b border-slate-200 px-5 py-4 dark:border-slate-800">
      <p className="text-sm text-slate-500 dark:text-slate-400">{session.merchant.name}</p>
      <p className="mt-0.5 text-3xl font-semibold tracking-tight text-slate-900 dark:text-white">
        {formatAmount(session.order.amount)}
      </p>
      <div className="mt-1 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
        <span>{session.order.receipt ? `Order ${session.order.receipt}` : ' '}</span>
        {view === 'paying' && (
          <span>
            Expires in <Countdown expiresAt={session.order.expires_at} />
          </span>
        )}
      </div>
    </header>
  );
}

function Screen({
  checkout,
  session,
  view,
  embedded,
}: {
  checkout: CheckoutState;
  session: CheckoutSession;
  view: CheckoutView;
  embedded: boolean;
}) {
  switch (view) {
    case 'paying':
      return <PayPanel checkout={checkout} session={session} />;
    case 'verifying':
      return (
        <Result icon="waiting" title="Waiting for confirmation">
          We have told {session.merchant.name} about your payment
          {session.payment?.utr ? (
            <>
              {' '}
              (reference <span className="font-mono">{session.payment.utr}</span>)
            </>
          ) : null}
          . This page updates by itself once they confirm it. You can keep it open or come back to
          this link later.
          {checkout.actionError && (
            <span className="mt-3 block">
              <Notice tone="error">{checkout.actionError}</Notice>
            </span>
          )}
        </Result>
      );
    case 'paid':
      return <PaidScreen session={session} embedded={embedded} />;
    case 'expired':
      return (
        <Result icon="stopped" title="This payment link has expired">
          No payment was received in time. Ask {session.merchant.name} for a new link. If you did
          pay, contact them with your bank reference number.
        </Result>
      );
    case 'unavailable':
      return (
        <Result icon="stopped" title="Payment is not available yet">
          {session.merchant.name} has not finished setting up how they get paid. Please contact
          them.
        </Result>
      );
  }
}

function PaidScreen({ session, embedded }: { session: CheckoutSession; embedded: boolean }) {
  const returnUrl = buildReturnUrl(session);

  // Standalone, the customer is sent back to the merchant's site. Embedded, the
  // merchant's own page is already behind this one and decides what happens next.
  useEffect(() => {
    if (!returnUrl || embedded) {
      return;
    }
    const timer = setTimeout(() => window.location.assign(returnUrl), REDIRECT_DELAY_MS);
    return () => clearTimeout(timer);
  }, [returnUrl, embedded]);

  return (
    <Result icon="success" title="Payment received">
      {session.merchant.name} has confirmed your payment of {formatAmount(session.order.amount)}.
      {session.payment?.utr && (
        <span className="mt-1 block">
          Reference <span className="font-mono">{session.payment.utr}</span>
        </span>
      )}
      <span className="mt-5 block">
        {embedded ? (
          <Button onClick={() => notifyParent({ type: 'close' })}>Done</Button>
        ) : returnUrl ? (
          <a
            href={returnUrl}
            className="inline-flex w-full items-center justify-center rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
          >
            Return to {session.merchant.name}
          </a>
        ) : null}
      </span>
    </Result>
  );
}

/** Shown only for test orders, so a developer can finish a checkout without paying. */
function TestTools({ checkout }: { checkout: CheckoutState }) {
  const ready = Boolean(checkout.session?.payment) && !checkout.busy;
  return (
    <section
      aria-label="Test tools"
      className="mt-5 rounded-lg border border-dashed border-amber-300 p-3 dark:border-amber-800"
    >
      <p className="mb-2 text-xs text-slate-500 dark:text-slate-400">
        Test tools: decide how this test payment ends.
      </p>
      <div className="grid grid-cols-2 gap-2">
        <Button variant="secondary" disabled={!ready} onClick={() => checkout.simulate('success')}>
          Simulate success
        </Button>
        <Button variant="secondary" disabled={!ready} onClick={() => checkout.simulate('failure')}>
          Simulate failure
        </Button>
      </div>
    </section>
  );
}

function Result({
  icon,
  title,
  children,
}: {
  icon: 'success' | 'waiting' | 'stopped';
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="px-2 py-6 text-center" role="status" aria-live="polite">
      <StatusIcon kind={icon} />
      <h1 className="mt-4 text-lg font-semibold text-slate-900 dark:text-white">{title}</h1>
      <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{children}</p>
    </div>
  );
}
