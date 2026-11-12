# @paygate/node

Node.js client for the PayGate API. No dependencies; needs Node 20 or newer.

## Use

```ts
import { PayGate } from '@paygate/node';

const paygate = new PayGate({
  keyId: process.env.PAYGATE_KEY_ID, // pg_test_... or pg_live_...
  keySecret: process.env.PAYGATE_KEY_SECRET,
  baseUrl: 'http://localhost:3000',
});

// 1. Create an order on your server. Amounts are in paise.
const order = await paygate.orders.create({
  amount: 49950, // ₹499.50
  receipt: 'INV-42',
  callback_url: 'https://yourshop.example/thanks',
});

// 2. Send the customer to the hosted checkout: <checkout url>/pay/<order.id>
```

Keep the key secret on your server. Never put it in a web page or a mobile app.

## Know when you are paid

Do not trust the customer's browser. Either handle the webhook:

```ts
import { PayGate, PayGateSignatureError, SIGNATURE_HEADER } from '@paygate/node';

// `rawBody` must be the request body exactly as received, before JSON parsing.
function handleWebhook(rawBody: string, headers: Record<string, string>) {
  let event;
  try {
    event = PayGate.webhooks.constructEvent(
      rawBody,
      headers[SIGNATURE_HEADER],
      process.env.PAYGATE_WEBHOOK_SECRET,
    );
  } catch (error) {
    if (error instanceof PayGateSignatureError) return 400;
    throw error;
  }
  if (event.type === 'order.paid') {
    // Mark the order paid in your database. The same event can arrive more
    // than once; use event.id to ignore repeats.
  }
  return 200;
}
```

or ask the API:

```ts
const order = await paygate.orders.get(orderId);
if (order.status === 'paid') {
  // ...
}
```

## What is in it

| Resource                 | Methods                                                               |
| ------------------------ | --------------------------------------------------------------------- |
| `paygate.account`        | `get`                                                                 |
| `paygate.orders`         | `create`, `get`, `list`                                               |
| `paygate.payments`       | `create`, `get`, `list`, `submitUtr`, `confirm`, `reject`, `simulate` |
| `paygate.refunds`        | `create`, `get`, `list`, `markProcessed`, `cancel`                    |
| `paygate.reconciliation` | `match`                                                               |
| `paygate.events`         | `get`, `list`                                                         |
| `PayGate.webhooks`       | `constructEvent`                                                      |

## Errors

| Class                    | Meaning                                                                  |
| ------------------------ | ------------------------------------------------------------------------ |
| `PayGateApiError`        | The API refused the request. Has `status`, `code`, `field`, `requestId`. |
| `PayGateConnectionError` | The API could not be reached or timed out, after retries.                |
| `PayGateSignatureError`  | A webhook's signature is missing, wrong or too old.                      |

All extend `PayGateError`.

## Retries

A request that fails because of the network, a rate limit or a server error is retried
up to twice, with a growing wait. This is safe for writes because every write carries an
idempotency key, so the API performs it once however often it is sent. Pass your own
key to stay safe across restarts of your process:

```ts
await paygate.orders.create({ amount: 49950 }, { idempotencyKey: `cart-${cart.id}` });
```
