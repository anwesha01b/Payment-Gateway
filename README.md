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

| Phase | Scope                                                   | State   |
| ----- | ------------------------------------------------------- | ------- |
| 1     | Foundation: monorepo, database schema, API skeleton, CI | Done    |
| 2     | Merchants, login, API keys, rate limiting               | Next    |
| 3     | Receiving accounts, orders, payments, UPI links         | Planned |
| 4     | Payment verification, reconciliation, refunds           | Planned |
| 5     | Webhooks                                                | Planned |
| 6     | Hosted checkout                                         | Planned |
| 7     | Merchant dashboard                                      | Planned |
| 8     | Node SDK and demo shop                                  | Planned |
| 9     | Hardening and API docs                                  | Planned |

## Layout

```
apps/api          NestJS REST API (PostgreSQL via Prisma, Redis)
packages/shared   Types and helpers shared across apps (ids, money, error codes)
```

## Run it locally

Needs Node.js 24+, pnpm and Docker.

```bash
pnpm install
cp apps/api/.env.example apps/api/.env
pnpm infra:up      # Postgres on localhost:5433, Redis on localhost:6379
pnpm db:deploy     # apply database migrations
pnpm dev           # API on http://localhost:3000
```

Check it is up: `GET http://localhost:3000/health/ready`.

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
