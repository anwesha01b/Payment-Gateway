/**
 * One-time setup for the demo shop: creates a demo merchant on your local
 * PayGate, with a test API key and a webhook endpoint pointing at the shop, and
 * writes them to `.env`. Run it while the API is running.
 *
 *   pnpm --filter @paygate/demo-shop configure [--force]
 */
import { randomBytes } from 'node:crypto';
import { existsSync, writeFileSync } from 'node:fs';
import { ENV_FILE } from './config.ts';

const API_URL = (process.env.PAYGATE_API_URL ?? 'http://localhost:3000').replace(/\/$/, '');
const CHECKOUT_URL = process.env.PAYGATE_CHECKOUT_URL ?? 'http://localhost:3001';
const SHOP_URL = (process.env.SHOP_URL ?? 'http://localhost:3003').replace(/\/$/, '');

async function post<T>(path: string, body: object, token?: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}/v1${path}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error(`Could not reach the PayGate API at ${API_URL}. Start it with: pnpm dev`);
  }
  const payload = (await response.json()) as { error?: { description?: string } };
  if (!response.ok) {
    throw new Error(`${path} failed: ${payload.error?.description ?? response.status}`);
  }
  return payload as T;
}

async function main(): Promise<void> {
  if (existsSync(ENV_FILE) && !process.argv.includes('--force')) {
    console.log(
      'apps/demo-shop/.env already exists. Use --force to replace it with a new merchant.',
    );
    return;
  }

  const email = `demo-shop-${randomBytes(4).toString('hex')}@demo.paygate.test`;
  const password = randomBytes(15).toString('base64url');

  const account = await post<{ session: { token: string } }>('/auth/signup', {
    name: 'Asha Textiles',
    email,
    password,
  });
  const token = account.session.token;
  const key = await post<{ key_id: string; key_secret: string }>(
    '/api-keys',
    { mode: 'test' },
    token,
  );
  const endpoint = await post<{ secret: string }>(
    '/webhook-endpoints',
    { mode: 'test', url: `${SHOP_URL}/webhooks/paygate`, events: ['order.paid'] },
    token,
  );

  writeFileSync(
    ENV_FILE,
    `# Created by the demo shop's setup script. Local test credentials only.
PAYGATE_KEY_ID=${key.key_id}
PAYGATE_KEY_SECRET=${key.key_secret}
PAYGATE_WEBHOOK_SECRET=${endpoint.secret}

PAYGATE_API_URL=${API_URL}
PAYGATE_CHECKOUT_URL=${CHECKOUT_URL}
SHOP_URL=${SHOP_URL}
PORT=${new URL(SHOP_URL).port || 3003}

# Sign in to the dashboard as the demo merchant with these.
DEMO_MERCHANT_EMAIL=${email}
DEMO_MERCHANT_PASSWORD=${password}
`,
    { mode: 0o600 },
  );

  console.log(`Created the demo merchant "Asha Textiles" with a test key and a webhook endpoint.
Credentials are in apps/demo-shop/.env, including a dashboard login.

Next: pnpm --filter @paygate/demo-shop start   then open ${SHOP_URL}`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
