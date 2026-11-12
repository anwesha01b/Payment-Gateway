import { createHmac, timingSafeEqual } from 'node:crypto';
import { PayGateSignatureError } from './errors.js';
import type { WebhookEvent } from './types.js';

/** The request header that carries a webhook's signature. */
export const SIGNATURE_HEADER = 'paygate-signature';

const DEFAULT_TOLERANCE_SECONDS = 5 * 60;

export interface VerifyOptions {
  /** How old a webhook may be before it is refused. Defaults to 300 seconds. */
  toleranceSeconds?: number;
  /** The current time in unix seconds. For tests. */
  nowSeconds?: number;
}

/**
 * Checks that a webhook really came from PayGate and returns its event.
 *
 * @param rawBody The request body exactly as received, before any JSON parsing.
 *   Re-serialising a parsed body changes its bytes and makes verification fail.
 * @param signature The value of the `PayGate-Signature` header.
 * @param secret The signing secret shown when the webhook endpoint was created.
 * @throws {PayGateSignatureError} If the signature is missing, wrong or too old.
 */
export function constructEvent<Data = unknown>(
  rawBody: string | Buffer,
  signature: string | string[] | undefined,
  secret: string,
  options: VerifyOptions = {},
): WebhookEvent<Data> {
  const body = typeof rawBody === 'string' ? rawBody : rawBody.toString('utf8');
  const header = Array.isArray(signature) ? signature[0] : signature;
  if (!header) {
    throw new PayGateSignatureError('The webhook has no PayGate-Signature header');
  }

  const fields = new Map(
    header.split(',').map((part) => {
      const separator = part.indexOf('=');
      return [part.slice(0, separator), part.slice(separator + 1)] as const;
    }),
  );
  const timestamp = Number(fields.get('t'));
  const received = fields.get('v1');
  if (!Number.isInteger(timestamp) || !received) {
    throw new PayGateSignatureError('The PayGate-Signature header is malformed');
  }

  const expected = createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
  if (!constantTimeEqual(received, expected)) {
    throw new PayGateSignatureError(
      'The webhook signature does not match. Check the signing secret and that the body is the raw request body.',
    );
  }

  // Checked after the signature, so only a genuine but old request gets this message.
  const now = options.nowSeconds ?? Math.floor(Date.now() / 1000);
  const tolerance = options.toleranceSeconds ?? DEFAULT_TOLERANCE_SECONDS;
  if (Math.abs(now - timestamp) > tolerance) {
    throw new PayGateSignatureError('The webhook is too old and may be a replay');
  }

  return JSON.parse(body) as WebhookEvent<Data>;
}

function constantTimeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
