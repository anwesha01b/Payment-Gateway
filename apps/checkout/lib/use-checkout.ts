'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckoutApiError, type CheckoutSession, checkoutApi, type PaymentMethod } from './api';
import { type CheckoutView, deriveView, initialMethod, needsPayment } from './view';

const POLL_INTERVAL_MS = 4000;

export interface Checkout {
  /** Null until the first load finishes. */
  session: CheckoutSession | null;
  view: CheckoutView | null;
  /** Set when the order could not be loaded at all. */
  loadError: CheckoutApiError | null;
  method: PaymentMethod | null;
  /** Something the customer should know, e.g. why their last attempt was rejected. */
  notice: string | null;
  /** Why the last thing the customer did failed. */
  actionError: string | null;
  busy: boolean;
  selectMethod: (method: PaymentMethod) => void;
  submitUtr: (utr: string) => Promise<void>;
  simulate: (outcome: 'success' | 'failure') => Promise<void>;
}

/** All of the checkout page's state and server communication. The components only render it. */
export function useCheckout(orderId: string): Checkout {
  const [session, setSession] = useState<CheckoutSession | null>(null);
  const [loadError, setLoadError] = useState<CheckoutApiError | null>(null);
  const [method, setMethod] = useState<PaymentMethod | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Counts state changes the customer caused. A poll that started before one of
  // them carries older data, and is thrown away instead of overwriting it.
  const generation = useRef(0);
  const starting = useRef(false);
  /** A method whose payment could not be started; not retried until the customer picks again. */
  const blockedMethod = useRef<PaymentMethod | null>(null);

  const view = session ? deriveView(session) : null;

  // Runs a customer action, applies its result, and reports its failure.
  const act = useCallback(async (request: () => Promise<CheckoutSession>): Promise<boolean> => {
    generation.current += 1;
    setBusy(true);
    setActionError(null);
    try {
      setSession(await request());
      return true;
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Something went wrong.');
      return false;
    } finally {
      generation.current += 1;
      setBusy(false);
    }
  }, []);

  // First load.
  useEffect(() => {
    let cancelled = false;
    checkoutApi
      .getSession(orderId)
      .then((loaded) => {
        if (!cancelled) {
          setSession(loaded);
          setMethod(initialMethod(loaded));
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setLoadError(
            error instanceof CheckoutApiError ? error : new CheckoutApiError(0, 'Could not load.'),
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [orderId]);

  // Whenever the chosen method has no open payment attempt on screen, get one.
  useEffect(() => {
    if (!session || view !== 'paying' || !method || !needsPayment(session, method)) {
      return;
    }
    if (starting.current || blockedMethod.current === method) {
      return;
    }
    const previous = session.payment;
    if (previous?.status === 'failed') {
      setNotice(
        `Your last payment could not be confirmed${previous.failure_reason ? `: ${previous.failure_reason}` : ''}. If you did pay, contact ${session.merchant.name}. Otherwise you can try again below.`,
      );
    }
    starting.current = true;
    void act(() => checkoutApi.startPayment(orderId, method)).then((started) => {
      starting.current = false;
      if (!started) {
        blockedMethod.current = method;
      }
    });
  }, [session, view, method, orderId, act]);

  // While waiting on the customer or the merchant, keep checking for news.
  const paymentId = session?.payment?.id;
  useEffect(() => {
    if (view !== 'paying' && view !== 'verifying') {
      return;
    }
    const timer = setInterval(() => {
      if (document.hidden || starting.current) {
        return;
      }
      const startedAt = generation.current;
      checkoutApi
        .getSession(orderId, paymentId)
        .then((latest) => {
          if (generation.current === startedAt) {
            setSession(latest);
          }
        })
        // A failed poll is not worth alarming the customer; the next one will retry.
        .catch(() => undefined);
    }, POLL_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [view, orderId, paymentId]);

  const selectMethod = useCallback((next: PaymentMethod) => {
    blockedMethod.current = null;
    setActionError(null);
    setMethod(next);
  }, []);

  const submitUtr = useCallback(
    async (utr: string) => {
      if (paymentId) {
        const accepted = await act(() => checkoutApi.submitUtr(orderId, paymentId, utr));
        if (accepted) {
          setNotice(null);
        }
      }
    },
    [act, orderId, paymentId],
  );

  const simulate = useCallback(
    async (outcome: 'success' | 'failure') => {
      if (paymentId) {
        await act(() => checkoutApi.simulate(orderId, paymentId, outcome));
      }
    },
    [act, orderId, paymentId],
  );

  return {
    session,
    view,
    loadError,
    method,
    notice,
    actionError,
    busy,
    selectMethod,
    submitUtr,
    simulate,
  };
}
