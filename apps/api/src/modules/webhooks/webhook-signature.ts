import { createHmac } from 'node:crypto';
import { constantTimeEqual } from '../../common/crypto/hash.js';

export const SIGNATURE_HEADER = 'paygate-signature';

const DEFAULT_TOLERANCE_SECONDS = 5 * 60;

/**
 * Signs a webhook body. The header value is `t=<unix seconds>,v1=<hex HMAC-SHA256>`,
 * where the HMAC covers `<t>.<body>`. Signing the timestamp together with the
 * body lets the receiver reject an old request that someone captured and resent.
 */
export function signWebhook(secret: string, body: string, timestampSeconds: number): string {
  return `t=${timestampSeconds},v1=${computeSignature(secret, body, timestampSeconds)}`;
}

/**
 * What a merchant's server does on receipt: true only if the body was signed
 * with this secret and the signature is recent.
 */
export function verifyWebhookSignature(
  secret: string,
  body: string,
  header: string | undefined,
  options: { toleranceSeconds?: number; nowSeconds?: number } = {},
): boolean {
  const fields = new Map(
    (header ?? '').split(',').map((part) => {
      const separator = part.indexOf('=');
      return [part.slice(0, separator), part.slice(separator + 1)] as const;
    }),
  );
  const timestamp = Number(fields.get('t'));
  const signature = fields.get('v1');
  if (!Number.isInteger(timestamp) || !signature) {
    return false;
  }

  const now = options.nowSeconds ?? Math.floor(Date.now() / 1000);
  const tolerance = options.toleranceSeconds ?? DEFAULT_TOLERANCE_SECONDS;
  if (Math.abs(now - timestamp) > tolerance) {
    return false;
  }
  return constantTimeEqual(signature, computeSignature(secret, body, timestamp));
}

function computeSignature(secret: string, body: string, timestampSeconds: number): string {
  return createHmac('sha256', secret).update(`${timestampSeconds}.${body}`).digest('hex');
}
