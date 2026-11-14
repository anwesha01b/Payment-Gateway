# Deploying PayGate

How to run PayGate somewhere other than your own machine, what to check before taking
real payments, and what it does not do yet.

## What runs

| Part      | What it is                          | Default port | Needs                    |
| --------- | ----------------------------------- | ------------ | ------------------------ |
| API       | `apps/api`, the only part with data | 3000         | PostgreSQL, Redis        |
| Checkout  | `apps/checkout`, the payment page   | 3001         | The API's public address |
| Dashboard | `apps/dashboard`, for merchants     | 3002         | The API's address        |

PostgreSQL holds everything that matters. Redis holds sign-in sessions and rate-limit
counters; losing it signs merchants out and nothing else.

## Layout

Put one reverse proxy (Caddy, nginx, a cloud load balancer) in front of all three and
let it handle HTTPS:

```
                      ┌──> api.example.com        -> API        :3000
internet ──> proxy ───┼──> pay.example.com        -> Checkout   :3001
            (HTTPS)   └──> dashboard.example.com  -> Dashboard  :3002
                                                       │
                                  Dashboard calls the API directly, inside the network
```

Set `TRUST_PROXY_HOPS=1` on the API. The API limits requests per client address, and
this tells it that the address to trust is the one the proxy reports. With the wrong
value, either everyone shares one limit or a caller can fake their address.

## Settings

### API

| Variable                          | Required | Purpose                                                              |
| --------------------------------- | -------- | -------------------------------------------------------------------- |
| `NODE_ENV`                        | yes      | Set to `production`.                                                 |
| `DATABASE_URL`                    | yes      | PostgreSQL connection string.                                        |
| `REDIS_URL`                       | yes      | Redis connection string.                                             |
| `DATA_ENCRYPTION_KEY`             | yes      | Encrypts bank account numbers and webhook secrets. See below.        |
| `PORT`                            | no       | Defaults to 3000.                                                    |
| `TRUST_PROXY_HOPS`                | no       | Number of proxies in front. `1` for the layout above. Defaults to 0. |
| `SESSION_TTL_SECONDS`             | no       | How long a dashboard sign-in lasts. Defaults to one day.             |
| `WORKERS_ENABLED`                 | no       | Run webhook delivery and order expiry here. Defaults to true.        |
| `WEBHOOK_ALLOW_PRIVATE_ADDRESSES` | no       | Leave unset. In production it defaults to false, which is correct.   |

Generate the encryption key once and keep it safe:

```bash
openssl rand -base64 32
```

**Back this key up separately from the database.** Without it, stored bank account
numbers and webhook signing secrets cannot be read, and there is no way to recover them.
The API refuses to start in production with the example key from `.env.example`.

### Checkout

| Variable              | Purpose                                                                      |
| --------------------- | ---------------------------------------------------------------------------- |
| `NEXT_PUBLIC_API_URL` | The API's public address, e.g. `https://api.example.com`. Set at build time. |

### Dashboard

| Variable                   | Purpose                                                                  |
| -------------------------- | ------------------------------------------------------------------------ |
| `API_URL`                  | The API's address as the dashboard's server reaches it. Can be internal. |
| `NEXT_PUBLIC_CHECKOUT_URL` | The checkout's public address, used in payment links. Set at build time. |

## Running it

**API.** Build the image from the repository root and run it. On start it applies any
pending database migrations, then serves.

```bash
docker build -f apps/api/Dockerfile -t paygate-api .
```

```bash
docker run -d -p 3000:3000 --env-file api.env paygate-api
```

**Checkout and dashboard.** Build with their settings in the environment, then start:

```bash
pnpm install --frozen-lockfile
pnpm --filter @paygate/shared build
pnpm --filter @paygate/checkout build && pnpm --filter @paygate/checkout start
pnpm --filter @paygate/dashboard build && pnpm --filter @paygate/dashboard start
```

Use Node.js 24. The database library does not officially support Node 26 yet.

**More than one API instance.** The API keeps no state of its own, so run as many as you
need behind the proxy. The background jobs claim their work with database locks, so they
are safe on every instance; to dedicate some instances to requests only, set
`WORKERS_ENABLED=false` on those.

## Watching it

- `GET /health` says the process is up. `GET /health/ready` says it can reach PostgreSQL
  and Redis; point your proxy's health check at this one.
- In production the API logs one JSON object per line. Every response carries an
  `x-request-id` header, which also appears in the logs and in error bodies.
- Webhook failures show in each endpoint's delivery log in the dashboard.

## Before taking real payments

- [ ] Everything is served over HTTPS, including the API.
- [ ] `NODE_ENV=production` and a private `DATA_ENCRYPTION_KEY`, backed up off the server.
- [ ] `TRUST_PROXY_HOPS` matches the number of proxies in front of the API.
- [ ] PostgreSQL has automatic backups, and you have restored one to prove it works.
- [ ] PostgreSQL and Redis are not reachable from the internet.
- [ ] You have paid a ₹1 live order with your own UPI ID and seen it arrive, using a few
      different UPI apps. Some apps limit or warn about link payments to personal UPI
      IDs; a merchant UPI ID from your bank is the most reliable.
- [ ] You have a habit, or a script, for confirming payments: checking the dashboard, or
      uploading your bank statement. Nothing is marked paid until you do.
- [ ] You have taken advice on whether your use needs a licence. PayGate never holds
      customer money, which is what keeps it outside payment-aggregator rules as we
      understand them, but that is not legal advice.

## What it does not do yet

Known gaps, so that none of them is a surprise:

- **Confirmation is not automatic.** No bank tells PayGate that money arrived. A payment
  is marked paid when the merchant confirms it or uploads a statement that proves it.
  A feed from a bank's API can be added by posting its credits to
  `POST /v1/reconciliation/match`.
- **No cards, wallets or international payments.** Only UPI and Indian bank transfers.
- **No password reset, email verification or two-step sign-in.** There is no email
  sending at all. A merchant who forgets their password needs it reset in the database.
- **An account can be locked out on purpose.** Ten sign-in attempts in fifteen minutes
  locks that account's sign-in for the rest of the window, whoever made them.
- **If Redis is down, rate limits are not enforced** and nobody can sign in to the
  dashboard. API keys keep working.
- **No audit trail** of who changed what in the dashboard.
- **No tool to rotate the encryption key.** Changing it means re-encrypting by hand.
- **Refunds are records, not transfers.** The merchant sends the money themselves.
- **Statement upload reads CSV only**, not PDF or Excel.
- **The CI workflow has never run.** It was rehearsed locally on a clean copy of the
  repository, but not on GitHub.
