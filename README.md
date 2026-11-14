# PayGate

A payment gateway where customers pay **directly into the merchant's own bank account**.
The gateway never holds money: it creates the payment request, verifies that the money
arrived, and notifies the merchant.

## How a payment works

1. The merchant registers a receiving account (their own UPI ID or bank account).
2. The merchant's server creates an order through the API.
3. Checkout shows a UPI link and QR code that pay the merchant's UPI ID, with the order
   reference embedded.
4. The customer pays from any UPI app. Money moves bank to bank.
5. The gateway verifies the payment (customer-submitted UTR, merchant confirmation, or
   bank-statement matching) and sends the merchant a signed webhook.

Card payments exist in test mode only. Real cards need an acquiring bank.

## Status

| Phase | Scope                                                   | State |
| ----- | ------------------------------------------------------- | ----- |
| 1     | Foundation: monorepo, database schema, API skeleton, CI | Done  |
| 2     | Merchants, login, API keys, rate limiting               | Done  |
| 3     | Receiving accounts, orders, payments, UPI links         | Done  |
| 4     | Payment verification, reconciliation, refunds           | Done  |
| 5     | Webhooks                                                | Done  |
| 6     | Hosted checkout                                         | Done  |
| 7     | Merchant dashboard                                      | Done  |
| 8     | Node SDK and demo shop                                  | Done  |
| 9     | Hardening and API docs                                  | Done  |

## Layout

```
apps/api          NestJS REST API (PostgreSQL via Prisma, Redis)
apps/checkout     Next.js hosted checkout page and the checkout.js embed script
apps/dashboard    Next.js merchant dashboard
apps/demo-shop    A tiny shop showing a complete integration, built on the SDK
packages/sdk-node Node.js client for the API (@paygate/node)
packages/shared   Types and helpers shared across apps (ids, money, error codes)
```

## Run it locally

Needs Node.js 24+, pnpm and Docker.

```bash
pnpm install
cp apps/api/.env.example apps/api/.env
pnpm infra:up      # Postgres on localhost:5433, Redis on localhost:6379
pnpm db:deploy     # apply database migrations
pnpm dev           # API on http://localhost:3000, checkout on :3001, dashboard on :3002
```

Check it is up: `GET http://localhost:3000/health/ready`.

To run it for real, see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md): settings, a production
image for the API, a checklist for before you take real payments, and a plain list of
what PayGate does not do yet.

## API

The full reference is served by the API itself: open `http://localhost:3000/docs` for a
readable page, or `http://localhost:3000/openapi.json` for an OpenAPI 3.1 document to
load into Postman or a code generator. Request rules in it are generated from the code
that validates requests, and a test fails if any route is missing from it.

The summary below covers the main endpoints.

Two kinds of caller use the API. A merchant's server sends an API key over HTTP basic
auth (key id as the username, key secret as the password), and the key decides the mode.
The dashboard sends the signed-in merchant's session token (`Authorization: Bearer <token>`)
and names the mode in an `X-PayGate-Mode` header. Endpoints marked "API key" below accept
either; those marked "session" accept only the dashboard.

| Endpoint                                              | Auth     | Purpose                                                       |
| ----------------------------------------------------- | -------- | ------------------------------------------------------------- |
| `POST /v1/auth/signup`                                | none     | Create a merchant account and sign in                         |
| `POST /v1/auth/login`                                 | none     | Sign in                                                       |
| `POST /v1/auth/logout`                                | session  | End the session                                               |
| `GET /v1/auth/me`                                     | session  | The signed-in merchant                                        |
| `POST /v1/api-keys`                                   | session  | Create a key; the secret is shown once                        |
| `GET /v1/api-keys`                                    | session  | List keys                                                     |
| `DELETE /v1/api-keys/:id`                             | session  | Revoke a key                                                  |
| `GET /v1/account`                                     | API key  | Check a key works and which mode it is in                     |
| `POST /v1/receiving-accounts`                         | session  | Register a UPI id or bank account to be paid into             |
| `GET /v1/receiving-accounts`                          | session  | List receiving accounts (account numbers masked)              |
| `POST /v1/receiving-accounts/:id/default`             | session  | Make an account the default for its type                      |
| `DELETE /v1/receiving-accounts/:id`                   | session  | Stop using an account                                         |
| `POST /v1/orders`                                     | API key  | Create an order for an amount                                 |
| `GET /v1/orders`, `GET /v1/orders/:id`                | API key  | List or fetch orders                                          |
| `POST /v1/orders/:id/payments`                        | API key  | Start a payment; returns the UPI link and QR, or bank details |
| `GET /v1/payments`, `GET /v1/payments/:id`            | API key  | List or fetch payments                                        |
| `POST /v1/payments/:id/utr`                           | API key  | Record the bank reference the customer gives after paying     |
| `POST /v1/payments/:id/confirm`                       | API key  | Merchant confirms the money arrived; marks the order paid     |
| `POST /v1/payments/:id/reject`                        | API key  | Merchant reports the money did not arrive                     |
| `POST /v1/payments/:id/simulate`                      | test key | Make a test payment succeed or fail                           |
| `POST /v1/reconciliation/match`                       | API key  | Capture payments proven by bank statement lines               |
| `POST /v1/payments/:id/refunds`                       | API key  | Record a full or partial refund                               |
| `POST /v1/refunds/:id/processed`                      | API key  | Mark a refund as sent, with its bank reference                |
| `POST /v1/refunds/:id/cancel`                         | API key  | Withdraw a pending refund                                     |
| `GET /v1/refunds`, `GET /v1/refunds/:id`              | API key  | List or fetch refunds                                         |
| `POST /v1/webhook-endpoints`                          | session  | Register a URL to notify; the signing secret is shown once    |
| `GET /v1/webhook-endpoints`                           | session  | List webhook endpoints                                        |
| `PATCH /v1/webhook-endpoints/:id`                     | session  | Change the URL or event types, or disable it                  |
| `DELETE /v1/webhook-endpoints/:id`                    | session  | Delete an endpoint and its delivery log                       |
| `GET /v1/webhook-endpoints/:id/deliveries`            | session  | Delivery log: status, attempts, last error                    |
| `POST /v1/webhook-deliveries/:id/retry`               | session  | Send a delivery again now                                     |
| `GET /v1/events`, `GET /v1/events/:id`                | API key  | Everything that happened, for catching up after downtime      |
| `GET /v1/dashboard/summary`                           | API key  | Totals shown on the dashboard's first screen                  |
| `GET /v1/checkout/orders/:id`                         | order id | What the checkout page shows; polled for status               |
| `POST /v1/checkout/orders/:id/payments`               | order id | Start or resume paying by a method                            |
| `POST /v1/checkout/orders/:id/payments/:pid/utr`      | order id | Customer reports their bank reference                         |
| `POST /v1/checkout/orders/:id/payments/:pid/simulate` | order id | Test orders only: finish the payment                          |

**How a payment becomes paid.** The gateway never sees the money move, so "paid" always
rests on evidence:

| Payment status         | Meaning                                                            |
| ---------------------- | ------------------------------------------------------------------ |
| `created`              | Waiting for the customer to pay                                    |
| `pending_verification` | The customer says they paid and gave a reference. Not proof.       |
| `captured`             | Confirmed by the merchant, a bank statement line, or the simulator |
| `failed`               | The merchant checked and the money did not arrive                  |

A statement line captures a payment only if it identifies exactly one open payment (by
bank reference or by the payment's own reference in the narration) and the amount matches
to the paisa. A failed payment can still be captured if the money turns up later.

**Refunds** are recorded, not sent: the merchant returns the money from their own bank,
and the gateway tracks it and stops refunds exceeding what was paid.

**Integrating from Node.** The SDK in `packages/sdk-node` wraps the API, retries safely
and verifies webhooks. See its [README](packages/sdk-node/README.md).

```ts
import { PayGate } from '@paygate/node';

const paygate = new PayGate({ keyId: 'pg_test_...', keySecret: '...' });
const order = await paygate.orders.create({ amount: 49950, receipt: 'INV-42' });
// send the customer to <checkout url>/pay/<order.id>
```

**Demo shop.** A complete example integration in about 300 lines, with no framework. With
`pnpm dev` running:

```bash
pnpm --filter @paygate/demo-shop configure   # once: creates a demo merchant, key and webhook
pnpm --filter @paygate/demo-shop start       # then open http://localhost:3003
```

Buy something, press "Simulate success" on the payment page, and the shop marks the order
paid when the webhook arrives. Its code shows the three rules of a safe integration: take
the price from your own catalogue, never from the browser; treat the page the customer
returns to as a hint and ask the server; and verify every webhook's signature. The
`configure` script also writes a dashboard login for the demo merchant to
`apps/demo-shop/.env`.

**Dashboard.** Open `http://localhost:3002`, create an account, and you can:

- see what was received and what needs checking, in test or live mode
- mark a payment as received or not received, and record refunds
- create a payment link for an amount and copy it to a customer
- upload a bank statement (CSV), say which column is which, and have every payment it
  proves marked as received
- manage receiving accounts, API keys and webhook endpoints, and read the webhook
  delivery log

The browser never holds the session token. The dashboard's own server keeps it in an
httpOnly cookie and forwards each request to the API, so a script injected into a page
cannot steal the session. Requests that change anything are accepted only from the
dashboard's own pages.

**Hosted checkout.** Create an order on your server, then send the customer to
`http://localhost:3001/pay/<order id>`. The page shows the UPI QR code or bank details,
takes the customer's bank reference, and updates by itself when the payment is confirmed.
Pass `callback_url` when creating the order to send the customer back to your site
afterwards, with `order_id`, `payment_id` and `status` added to the URL.

To open the checkout on top of your own page instead:

```html
<script src="http://localhost:3001/checkout.js"></script>
<script>
  PayGate.open({
    orderId: 'order_...',
    onSuccess: (result) => {
      /* update the page */
    },
    onClose: () => {},
  });
</script>
```

`onSuccess`, and the parameters on `callback_url`, come from the customer's browser and can
be faked. Use them to update what the customer sees. Release goods only after your server
has confirmed the payment, from the webhook or by fetching the order with your API key.
Try it at `http://localhost:3001/embed-demo.html`.

The checkout endpoints take no API key, because a browser cannot keep one secret. Knowing
the order id is what grants access; ids are 16 random characters and cannot be guessed.
They are the only endpoints other websites' scripts may call.

**Webhooks.** Each event is sent as a `POST` with a JSON body
`{ id, type, mode, created_at, data }`, where `data` is the resource as the API returns it.
Event types: `payment.pending_verification`, `payment.captured`, `payment.failed`,
`payment.expired`, `order.paid`, `order.expired`, `refund.created`, `refund.processed`,
`refund.failed`.

- **Verify every webhook.** The `PayGate-Signature` header is `t=<unix seconds>,v1=<hex>`,
  where `v1` is the HMAC-SHA256 of `<t>.<raw request body>` using the endpoint's secret.
  Reject it if the signature differs or `t` is more than five minutes old.
- **Expect duplicates.** A delivery is retried until your server answers with a 2xx status,
  so the same event can arrive twice. `PayGate-Event-Id` is the same on every retry; use it
  to ignore repeats.
- **Retries** follow 1 min, 5 min, 30 min, 2 h, 6 h, 12 h and 24 h after each failure, then
  the delivery is marked failed. Your server has 10 seconds to answer.
- **Order is not guaranteed.** Use `created_at`, or fetch the resource, if order matters.

**Background jobs** (webhook delivery, order expiry) run inside the API process. They claim
work with database row locks, so several instances can run them at once. Set
`WORKERS_ENABLED=false` on instances that should only serve requests.

**Test and live mode.** A test key (`pg_test_...`) needs no setup: payments point at a
sandbox payee and no money can move. A live key (`pg_live_...`) pays into the merchant's
registered receiving account, so one must exist first.

**Safe retries.** `POST` requests made with an API key accept an `Idempotency-Key`
header. Repeating a request with the same key returns the original response instead of
acting twice.

**Lists** return `{ items, has_more }`, newest first. Page with `?limit=` (1 to 100) and
`?starting_after=<id of the last item>`.

Rate limits: 10 sign-up/login requests per minute per address, 300 other requests per
minute per address, 600 per minute per API key.

## Commands

| Command           | What it does                                       |
| ----------------- | -------------------------------------------------- |
| `pnpm test`       | Unit tests                                         |
| `pnpm test:e2e`   | End-to-end tests against the local Postgres/Redis  |
| `pnpm lint`       | Lint                                               |
| `pnpm typecheck`  | Type-check every package                           |
| `pnpm build`      | Build every package                                |
| `pnpm db:migrate` | Create and apply a migration after a schema change |

## Conventions

- **Money** is an integer in paise everywhere. Never a float.
- **Ids** are prefixed by resource type: `order_...`, `pay_...`.
- **Errors** always have the shape `{ "error": { "code", "description", "field?", "request_id" } }`.
- **Test and live data never mix**: every merchant-owned row carries its mode.
