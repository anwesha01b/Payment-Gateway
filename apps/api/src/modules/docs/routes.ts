import type { z } from 'zod';
import { createApiKeySchema } from '../api-keys/api-keys.controller.js';
import { loginSchema, signupSchema } from '../auth/auth.schemas.js';
import { sessionQuerySchema } from '../checkout/checkout.controller.js';
import { listEventsSchema } from '../events/events.controller.js';
import { createOrderSchema, listOrdersSchema } from '../orders/orders.schemas.js';
import {
  confirmPaymentSchema,
  createPaymentSchema,
  listPaymentsSchema,
  rejectPaymentSchema,
  simulatePaymentSchema,
  submitUtrSchema,
} from '../payments/payments.schemas.js';
import { createReceivingAccountSchema } from '../receiving-accounts/receiving-accounts.schemas.js';
import { matchSchema } from '../reconciliation/reconciliation.controller.js';
import {
  createRefundSchema,
  listRefundsSchema,
  markRefundProcessedSchema,
} from '../refunds/refunds.schemas.js';
import {
  createWebhookEndpointSchema,
  listDeliveriesSchema,
  updateWebhookEndpointSchema,
} from '../webhooks/webhook-endpoints.schemas.js';

/**
 * Who may call a route.
 * - `merchant`: an API key, or a dashboard session naming its mode.
 * - `session`: a dashboard session only.
 * - `order`: nobody signs in; knowing the order id grants access.
 * - `none`: open to anyone.
 */
export type Access = 'merchant' | 'session' | 'order' | 'none';

export interface DocumentedRoute {
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  /** As served, with `{name}` for path parameters. */
  path: string;
  group: string;
  summary: string;
  access: Access;
  /** Validation schema of the JSON body. The reference is generated from it. */
  body?: z.ZodType;
  /** Validation schema of the query string. */
  query?: z.ZodType;
  /**
   * Name of the resource returned; `Page<Name>` for a paged list, `List<Name>` for
   * a short list returned whole; absent for no content.
   */
  returns?: string;
  /** Success status, when it is not 200. */
  status?: 201 | 204;
  /** True if the route honours the Idempotency-Key header. */
  idempotent?: boolean;
}

const ACCOUNT = 'Account and sign-in';
const KEYS = 'API keys';
const ACCOUNTS = 'Receiving accounts';
const ORDERS = 'Orders';
const PAYMENTS = 'Payments';
const REFUNDS = 'Refunds';
const RECONCILIATION = 'Bank statement matching';
const EVENTS = 'Events';
const WEBHOOKS = 'Webhook endpoints';
const CHECKOUT = 'Hosted checkout';
const SYSTEM = 'System';

/**
 * Every route the API serves. A test compares this list with the routes the
 * application actually registers, so a route cannot be added, removed or
 * renamed without the reference being updated.
 */
export const ROUTES: DocumentedRoute[] = [
  // Account and sign-in
  {
    method: 'POST',
    path: '/v1/auth/signup',
    group: ACCOUNT,
    summary: 'Create a merchant account and sign in',
    access: 'none',
    body: signupSchema,
    returns: 'AuthResult',
    status: 201,
  },
  {
    method: 'POST',
    path: '/v1/auth/login',
    group: ACCOUNT,
    summary: 'Sign in',
    access: 'none',
    body: loginSchema,
    returns: 'AuthResult',
  },
  {
    method: 'POST',
    path: '/v1/auth/logout',
    group: ACCOUNT,
    summary: 'End the session',
    access: 'session',
    status: 204,
  },
  {
    method: 'GET',
    path: '/v1/auth/me',
    group: ACCOUNT,
    summary: 'The signed-in merchant',
    access: 'session',
    returns: 'Merchant',
  },
  {
    method: 'GET',
    path: '/v1/account',
    group: ACCOUNT,
    summary: 'Check that credentials work, and in which mode',
    access: 'merchant',
    returns: 'Account',
  },
  {
    method: 'GET',
    path: '/v1/dashboard/summary',
    group: ACCOUNT,
    summary: 'Totals for the dashboard’s first screen',
    access: 'merchant',
    returns: 'Summary',
  },

  // API keys
  {
    method: 'POST',
    path: '/v1/api-keys',
    group: KEYS,
    summary: 'Create a key. The only response that contains its secret',
    access: 'session',
    body: createApiKeySchema,
    returns: 'ApiKey',
    status: 201,
  },
  {
    method: 'GET',
    path: '/v1/api-keys',
    group: KEYS,
    summary: 'List keys',
    access: 'session',
    returns: 'List<ApiKey>',
  },
  {
    method: 'DELETE',
    path: '/v1/api-keys/{id}',
    group: KEYS,
    summary: 'Revoke a key, effective at once',
    access: 'session',
    status: 204,
  },

  // Receiving accounts
  {
    method: 'POST',
    path: '/v1/receiving-accounts',
    group: ACCOUNTS,
    summary: 'Register a UPI id or bank account to be paid into',
    access: 'session',
    body: createReceivingAccountSchema,
    returns: 'ReceivingAccount',
    status: 201,
  },
  {
    method: 'GET',
    path: '/v1/receiving-accounts',
    group: ACCOUNTS,
    summary: 'List receiving accounts',
    access: 'session',
    returns: 'List<ReceivingAccount>',
  },
  {
    method: 'POST',
    path: '/v1/receiving-accounts/{id}/default',
    group: ACCOUNTS,
    summary: 'Make an account the default for its type',
    access: 'session',
    returns: 'ReceivingAccount',
  },
  {
    method: 'DELETE',
    path: '/v1/receiving-accounts/{id}',
    group: ACCOUNTS,
    summary: 'Stop receiving payments into an account',
    access: 'session',
    status: 204,
  },

  // Orders
  {
    method: 'POST',
    path: '/v1/orders',
    group: ORDERS,
    summary: 'Create an order for an amount',
    access: 'merchant',
    body: createOrderSchema,
    returns: 'Order',
    status: 201,
    idempotent: true,
  },
  {
    method: 'GET',
    path: '/v1/orders',
    group: ORDERS,
    summary: 'List orders',
    access: 'merchant',
    query: listOrdersSchema,
    returns: 'Page<Order>',
  },
  {
    method: 'GET',
    path: '/v1/orders/{id}',
    group: ORDERS,
    summary: 'Fetch an order',
    access: 'merchant',
    returns: 'Order',
  },

  // Payments
  {
    method: 'POST',
    path: '/v1/orders/{orderId}/payments',
    group: PAYMENTS,
    summary: 'Start a payment; returns how the customer pays',
    access: 'merchant',
    body: createPaymentSchema,
    returns: 'PaymentDetail',
    status: 201,
    idempotent: true,
  },
  {
    method: 'GET',
    path: '/v1/payments',
    group: PAYMENTS,
    summary: 'List payments',
    access: 'merchant',
    query: listPaymentsSchema,
    returns: 'Page<Payment>',
  },
  {
    method: 'GET',
    path: '/v1/payments/{id}',
    group: PAYMENTS,
    summary: 'Fetch a payment and its instructions',
    access: 'merchant',
    returns: 'PaymentDetail',
  },
  {
    method: 'POST',
    path: '/v1/payments/{id}/utr',
    group: PAYMENTS,
    summary: 'Record the bank reference a customer gives after paying. A claim, not proof',
    access: 'merchant',
    body: submitUtrSchema,
    returns: 'PaymentDetail',
    idempotent: true,
  },
  {
    method: 'POST',
    path: '/v1/payments/{id}/confirm',
    group: PAYMENTS,
    summary: 'The merchant has seen the money arrive. Marks the order paid',
    access: 'merchant',
    body: confirmPaymentSchema,
    returns: 'PaymentDetail',
    idempotent: true,
  },
  {
    method: 'POST',
    path: '/v1/payments/{id}/reject',
    group: PAYMENTS,
    summary: 'The merchant checked and the money did not arrive',
    access: 'merchant',
    body: rejectPaymentSchema,
    returns: 'PaymentDetail',
    idempotent: true,
  },
  {
    method: 'POST',
    path: '/v1/payments/{id}/simulate',
    group: PAYMENTS,
    summary: 'Test mode only: make a payment succeed or fail',
    access: 'merchant',
    body: simulatePaymentSchema,
    returns: 'PaymentDetail',
    idempotent: true,
  },

  // Refunds
  {
    method: 'POST',
    path: '/v1/payments/{paymentId}/refunds',
    group: REFUNDS,
    summary: 'Record a full or partial refund',
    access: 'merchant',
    body: createRefundSchema,
    returns: 'Refund',
    status: 201,
    idempotent: true,
  },
  {
    method: 'GET',
    path: '/v1/refunds',
    group: REFUNDS,
    summary: 'List refunds',
    access: 'merchant',
    query: listRefundsSchema,
    returns: 'Page<Refund>',
  },
  {
    method: 'GET',
    path: '/v1/refunds/{id}',
    group: REFUNDS,
    summary: 'Fetch a refund',
    access: 'merchant',
    returns: 'Refund',
  },
  {
    method: 'POST',
    path: '/v1/refunds/{id}/processed',
    group: REFUNDS,
    summary: 'The merchant has sent the money back',
    access: 'merchant',
    body: markRefundProcessedSchema,
    returns: 'Refund',
    idempotent: true,
  },
  {
    method: 'POST',
    path: '/v1/refunds/{id}/cancel',
    group: REFUNDS,
    summary: 'Withdraw a pending refund',
    access: 'merchant',
    returns: 'Refund',
    idempotent: true,
  },

  // Bank statement matching
  {
    method: 'POST',
    path: '/v1/reconciliation/match',
    group: RECONCILIATION,
    summary: 'Capture the payments proven by bank statement lines',
    access: 'merchant',
    body: matchSchema,
    returns: 'MatchResponse',
  },

  // Events
  {
    method: 'GET',
    path: '/v1/events',
    group: EVENTS,
    summary: 'List everything that happened, for catching up after downtime',
    access: 'merchant',
    query: listEventsSchema,
    returns: 'Page<Event>',
  },
  {
    method: 'GET',
    path: '/v1/events/{id}',
    group: EVENTS,
    summary: 'Fetch an event',
    access: 'merchant',
    returns: 'Event',
  },

  // Webhook endpoints
  {
    method: 'POST',
    path: '/v1/webhook-endpoints',
    group: WEBHOOKS,
    summary: 'Register an address to notify. The only response that contains its signing secret',
    access: 'session',
    body: createWebhookEndpointSchema,
    returns: 'WebhookEndpoint',
    status: 201,
  },
  {
    method: 'GET',
    path: '/v1/webhook-endpoints',
    group: WEBHOOKS,
    summary: 'List webhook endpoints',
    access: 'session',
    returns: 'List<WebhookEndpoint>',
  },
  {
    method: 'PATCH',
    path: '/v1/webhook-endpoints/{id}',
    group: WEBHOOKS,
    summary: 'Change the address or events, or turn it on or off',
    access: 'session',
    body: updateWebhookEndpointSchema,
    returns: 'WebhookEndpoint',
  },
  {
    method: 'DELETE',
    path: '/v1/webhook-endpoints/{id}',
    group: WEBHOOKS,
    summary: 'Delete an endpoint and its delivery log',
    access: 'session',
    status: 204,
  },
  {
    method: 'GET',
    path: '/v1/webhook-endpoints/{id}/deliveries',
    group: WEBHOOKS,
    summary: 'The delivery log of an endpoint',
    access: 'session',
    query: listDeliveriesSchema,
    returns: 'Page<WebhookDelivery>',
  },
  {
    method: 'POST',
    path: '/v1/webhook-deliveries/{id}/retry',
    group: WEBHOOKS,
    summary: 'Send a delivery again now',
    access: 'session',
    returns: 'WebhookDelivery',
  },

  // Hosted checkout
  {
    method: 'GET',
    path: '/v1/checkout/orders/{orderId}',
    group: CHECKOUT,
    summary: 'What the checkout page shows; polled for the payment’s status',
    access: 'order',
    query: sessionQuerySchema,
    returns: 'CheckoutSession',
  },
  {
    method: 'POST',
    path: '/v1/checkout/orders/{orderId}/payments',
    group: CHECKOUT,
    summary: 'Start, or resume, paying by a method',
    access: 'order',
    body: createPaymentSchema,
    returns: 'CheckoutSession',
  },
  {
    method: 'POST',
    path: '/v1/checkout/orders/{orderId}/payments/{paymentId}/utr',
    group: CHECKOUT,
    summary: 'The customer reports their bank reference',
    access: 'order',
    body: submitUtrSchema,
    returns: 'CheckoutSession',
  },
  {
    method: 'POST',
    path: '/v1/checkout/orders/{orderId}/payments/{paymentId}/simulate',
    group: CHECKOUT,
    summary: 'Test orders only: finish the payment',
    access: 'order',
    body: simulatePaymentSchema,
    returns: 'CheckoutSession',
  },

  // System
  {
    method: 'GET',
    path: '/health',
    group: SYSTEM,
    summary: 'The process is running',
    access: 'none',
    returns: 'Health',
  },
  {
    method: 'GET',
    path: '/health/ready',
    group: SYSTEM,
    summary: 'The process can serve traffic: its database and Redis respond',
    access: 'none',
    returns: 'Health',
  },
];
