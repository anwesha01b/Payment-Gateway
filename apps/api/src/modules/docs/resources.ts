/**
 * The shapes the API returns, written as JSON Schema for the API reference.
 *
 * Request shapes are generated from the validation rules, so they cannot go
 * stale. Responses are plain TypeScript interfaces with nothing to generate
 * from, so they are described here by hand; keep them in step with the
 * presenters when a response changes.
 */

type Schema = Record<string, unknown>;

const string = (description?: string): Schema => ({ type: 'string', description });
const nullableString = (description?: string): Schema => ({
  type: ['string', 'null'],
  description,
});
const paise = (description: string): Schema => ({
  type: 'integer',
  description: `${description} In paise.`,
});
const timestamp = (description?: string): Schema => ({
  type: 'string',
  format: 'date-time',
  description,
});
const oneOf = (values: string[], description?: string): Schema => ({
  type: 'string',
  enum: values,
  description,
});
const ref = (name: string): Schema => ({ $ref: `#/components/schemas/${name}` });

/** An object whose listed properties are all always present. */
function object(description: string, properties: Record<string, Schema>): Schema {
  return { type: 'object', description, properties, required: Object.keys(properties) };
}

/** A short list that is always returned whole. */
export function listOf(name: string): Schema {
  return object('Every item; this list is not paged.', {
    items: { type: 'array', items: ref(name) },
  });
}

export function pageOf(name: string): Schema {
  return object('One page of a list, newest first.', {
    items: { type: 'array', items: ref(name) },
    has_more: { type: 'boolean', description: 'True if more items exist after the last one.' },
  });
}

const MODE = oneOf(['test', 'live']);
const METHOD = oneOf(['upi', 'bank_transfer']);
const notes: Schema = {
  type: 'object',
  additionalProperties: { type: 'string' },
  description: 'Free-form data you attached.',
};

const instructionsBase = {
  payee_name: string('Who the customer is paying.'),
  reference: string('Identifies this payment in both sides’ bank records.'),
  expires_at: timestamp(),
  sandbox: { type: 'boolean', description: 'True for test payments: the payee is not real.' },
};

export const RESOURCES: Record<string, Schema> = {
  Error: object('Every error has this shape.', {
    error: {
      type: 'object',
      required: ['code', 'description'],
      properties: {
        code: oneOf(
          [
            'BAD_REQUEST_ERROR',
            'AUTHENTICATION_ERROR',
            'FORBIDDEN_ERROR',
            'NOT_FOUND_ERROR',
            'CONFLICT_ERROR',
            'RATE_LIMIT_ERROR',
            'SERVER_ERROR',
            'SERVICE_UNAVAILABLE_ERROR',
          ],
          'Stable; safe to branch on.',
        ),
        description: string('Written for people; may change.'),
        field: string('The request field at fault, when there is one.'),
        request_id: string('Quote this when asking for help.'),
      },
    },
  }),

  Merchant: object('A merchant account.', {
    id: string(),
    name: string('Shown to customers when they pay.'),
    email: string(),
    created_at: timestamp(),
  }),

  AuthResult: object('A merchant and a new dashboard session.', {
    merchant: ref('Merchant'),
    session: object('Send the token as a bearer token.', {
      token: string(),
      expires_at: timestamp(),
    }),
  }),

  Account: object('Who an API key or session belongs to.', {
    merchant_id: string(),
    name: string(),
    mode: MODE,
  }),

  ApiKey: object('An API key. The secret is returned only when the key is created.', {
    id: string(),
    key_id: string('The public half; the username in basic auth.'),
    mode: MODE,
    created_at: timestamp(),
    last_used_at: { ...timestamp(), type: ['string', 'null'] },
    revoked_at: { ...timestamp(), type: ['string', 'null'] },
  }),

  ReceivingAccount: object('Where customers’ money goes: the merchant’s own account.', {
    id: string(),
    type: oneOf(['upi', 'bank_account']),
    label: string(),
    payee_name: string(),
    vpa: nullableString('The UPI id, for a UPI account.'),
    account_number_last4: nullableString('Bank account numbers are only ever shown masked.'),
    ifsc: nullableString(),
    is_default: { type: 'boolean' },
    created_at: timestamp(),
  }),

  Order: object('A request to be paid a fixed amount.', {
    id: string(),
    amount: paise('What the customer must pay.'),
    amount_paid: paise('What has been received.'),
    amount_due: paise('What is still owed.'),
    currency: oneOf(['INR']),
    receipt: nullableString('Your own reference.'),
    callback_url: nullableString('Where the checkout returns the customer.'),
    status: oneOf(
      ['created', 'attempted', 'paid', 'expired'],
      'attempted: a payment was started. paid: the money is confirmed.',
    ),
    notes,
    expires_at: timestamp(),
    created_at: timestamp(),
  }),

  Payment: object('One attempt by a customer to pay an order.', {
    id: string(),
    order_id: string(),
    amount: paise('The amount of the payment.'),
    amount_refunded: paise('Refunded so far, including refunds not yet sent.'),
    refund_status: { type: ['string', 'null'], enum: ['partial', 'full', null] },
    currency: oneOf(['INR']),
    method: METHOD,
    status: oneOf(
      ['created', 'pending_verification', 'captured', 'failed', 'expired'],
      'pending_verification: the customer says they paid; not proof. captured: the money is confirmed.',
    ),
    utr: nullableString('Bank reference number of the transfer, once known.'),
    verification_source: {
      type: ['string', 'null'],
      enum: ['customer_utr', 'merchant_manual', 'statement_match', 'bank_api', 'simulator', null],
      description: 'How the gateway learned the money arrived.',
    },
    failure_code: nullableString(),
    failure_reason: nullableString(),
    created_at: timestamp(),
    captured_at: { ...timestamp(), type: ['string', 'null'] },
  }),

  PaymentInstructions: {
    description:
      'How the customer pays. Null once the payment no longer awaits them (paid, failed or expired).',
    oneOf: [
      { type: 'null' },
      object('Pay by UPI.', {
        type: oneOf(['upi_payment']),
        ...instructionsBase,
        payee_vpa: string(),
        upi_link: string('Opens the customer’s UPI app with the payment filled in.'),
        qr_image: string('The same link as a QR code, usable directly as an image src.'),
      }),
      object('Pay by bank transfer.', {
        type: oneOf(['bank_transfer']),
        ...instructionsBase,
        account_number: string(),
        ifsc: string(),
      }),
    ],
  },

  PaymentDetail: {
    description: 'A payment together with how the customer pays it.',
    allOf: [
      ref('Payment'),
      {
        type: 'object',
        required: ['instructions'],
        properties: { instructions: ref('PaymentInstructions') },
      },
    ],
  },

  Refund: object('A refund, recorded here and sent by the merchant from their own bank.', {
    id: string(),
    payment_id: string(),
    amount: paise('The amount refunded.'),
    currency: oneOf(['INR']),
    status: oneOf(['pending', 'processed', 'failed'], 'failed means the refund was cancelled.'),
    utr: nullableString('Bank reference of the refund transfer, once sent.'),
    notes,
    created_at: timestamp(),
  }),

  MatchResponse: object('What happened to each statement line.', {
    results: {
      type: 'array',
      items: {
        type: 'object',
        required: ['index', 'outcome'],
        properties: {
          index: { type: 'integer', description: 'Position of the line in the request.' },
          outcome: oneOf([
            'matched',
            'already_captured',
            'amount_mismatch',
            'ambiguous',
            'conflict',
            'unmatched',
          ]),
          payment_id: string(),
          detail: string(),
        },
      },
    },
    summary: {
      type: 'object',
      additionalProperties: { type: 'integer' },
      description: 'How many lines had each outcome.',
    },
  }),

  Event: object('Something that happened on the account.', {
    id: string('The same on every webhook retry; use it to ignore duplicates.'),
    type: string('For example payment.captured or order.paid.'),
    created_at: timestamp(),
    data: { type: 'object', description: 'The resource as the API returns it.' },
  }),

  WebhookEndpoint: object('An address PayGate notifies. The secret is returned only at creation.', {
    id: string(),
    mode: MODE,
    url: string(),
    events: { type: 'array', items: { type: 'string' }, description: '"*" means every event.' },
    enabled: { type: 'boolean' },
    created_at: timestamp(),
  }),

  WebhookDelivery: object('One event’s delivery to one endpoint.', {
    id: string(),
    event_id: string(),
    event_type: string(),
    status: oneOf(['pending', 'succeeded', 'failed']),
    attempts: { type: 'integer' },
    last_response_code: { type: ['integer', 'null'] },
    last_error: nullableString(),
    last_attempt_at: { ...timestamp(), type: ['string', 'null'] },
    next_attempt_at: { ...timestamp(), type: ['string', 'null'] },
    created_at: timestamp(),
  }),

  CheckoutSession: object('Everything the hosted checkout page shows for an order.', {
    order: {
      type: 'object',
      description: 'The order, without anything private to the merchant.',
    },
    merchant: object('Who is being paid.', { name: string() }),
    mode: MODE,
    methods: { type: 'array', items: METHOD, description: 'Ways this order can be paid now.' },
    payment: {
      type: ['object', 'null'],
      description: 'The attempt the customer is on, with its instructions.',
    },
  }),

  Summary: object('Totals for the dashboard’s first screen.', {
    window_days: { type: 'integer' },
    captured: ref('Total'),
    pending_verification: ref('Total'),
    open_orders: ref('Total'),
    pending_refunds: ref('Total'),
  }),

  Total: object('A count and the sum of its amounts.', {
    count: { type: 'integer' },
    amount: paise('The sum.'),
  }),

  Health: object('Whether the service can take traffic.', {
    status: oneOf(['ok', 'unavailable']),
  }),
};
