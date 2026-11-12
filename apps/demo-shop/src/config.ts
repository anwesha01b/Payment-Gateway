import { existsSync } from 'node:fs';

export interface Config {
  keyId: string;
  keySecret: string;
  webhookSecret: string;
  apiUrl: string;
  checkoutUrl: string;
  shopUrl: string;
  port: number;
}

export const ENV_FILE = new URL('../.env', import.meta.url);

const trimSlash = (url: string) => url.replace(/\/$/, '');

/** Reads the shop's settings, and explains how to create them if they are missing. */
export function loadConfig(): Config {
  if (existsSync(ENV_FILE)) {
    process.loadEnvFile(ENV_FILE);
  }
  const { PAYGATE_KEY_ID, PAYGATE_KEY_SECRET, PAYGATE_WEBHOOK_SECRET } = process.env;
  if (!PAYGATE_KEY_ID || !PAYGATE_KEY_SECRET || !PAYGATE_WEBHOOK_SECRET) {
    throw new Error(
      'The demo shop has no PayGate credentials yet.\n' +
        'With the API running, create them with:\n\n' +
        '  pnpm --filter @paygate/demo-shop configure\n',
    );
  }
  return {
    keyId: PAYGATE_KEY_ID,
    keySecret: PAYGATE_KEY_SECRET,
    webhookSecret: PAYGATE_WEBHOOK_SECRET,
    apiUrl: trimSlash(process.env.PAYGATE_API_URL ?? 'http://localhost:3000'),
    checkoutUrl: trimSlash(process.env.PAYGATE_CHECKOUT_URL ?? 'http://localhost:3001'),
    shopUrl: trimSlash(process.env.SHOP_URL ?? 'http://localhost:3003'),
    port: Number(process.env.PORT ?? 3003),
  };
}
