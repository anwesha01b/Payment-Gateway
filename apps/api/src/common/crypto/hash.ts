import { createHash, timingSafeEqual } from 'node:crypto';

/**
 * SHA-256 hex digest. Suitable for high-entropy random secrets (API key secrets,
 * session tokens), where a fast hash is safe. Never use it for passwords.
 */
export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/** Compares two strings without leaking, through timing, where they first differ. */
export function constantTimeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
