const ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const ID_LENGTH = 16;
// Largest multiple of the alphabet size that fits in a byte. Bytes at or above
// it are discarded so every character is equally likely.
const UNBIASED_LIMIT = 256 - (256 % ALPHABET.length);

/** Prefix of each public resource id, e.g. `order_9A33XWu170gUtm8k`. */
export const IdPrefix = {
  Merchant: 'mer',
  ApiKey: 'key',
  ReceivingAccount: 'acct',
  Order: 'order',
  Payment: 'pay',
  Refund: 'rfnd',
  WebhookEndpoint: 'whe',
  Event: 'evt',
  WebhookDelivery: 'whd',
} as const;

export type IdPrefix = (typeof IdPrefix)[keyof typeof IdPrefix];

/** Random base62 string from a cryptographically secure source. */
export function randomToken(length: number): string {
  let token = '';
  while (token.length < length) {
    const bytes = globalThis.crypto.getRandomValues(new Uint8Array(length));
    for (const byte of bytes) {
      if (byte < UNBIASED_LIMIT && token.length < length) {
        token += ALPHABET[byte % ALPHABET.length];
      }
    }
  }
  return token;
}

export function generateId(prefix: IdPrefix): string {
  return `${prefix}_${randomToken(ID_LENGTH)}`;
}

export function hasIdPrefix(id: string, prefix: IdPrefix): boolean {
  return new RegExp(`^${prefix}_[0-9A-Za-z]{${ID_LENGTH}}$`).test(id);
}
