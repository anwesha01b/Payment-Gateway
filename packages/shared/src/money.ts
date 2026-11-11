/**
 * Amounts are integers in the smallest currency unit (paise for INR) everywhere:
 * in the API, the database and the SDK. Floats are never used for money.
 */

export const Currency = {
  INR: 'INR',
} as const;

export type Currency = (typeof Currency)[keyof typeof Currency];

const MINOR_UNITS_PER_MAJOR: Record<Currency, number> = {
  INR: 100,
};

/** Smallest chargeable amount: Rs 1. */
export const MIN_AMOUNT = 100;
/** Largest chargeable amount: Rs 1 crore. Fits the database's 32-bit integer column. */
export const MAX_AMOUNT = 1_000_000_000;

export function isValidAmount(amount: unknown): amount is number {
  return (
    typeof amount === 'number' &&
    Number.isSafeInteger(amount) &&
    amount >= MIN_AMOUNT &&
    amount <= MAX_AMOUNT
  );
}

/** Decimal string in major units, e.g. 49950 -> "499.50". Used in UPI payment links. */
export function toMajorUnitString(amount: number, currency: Currency = Currency.INR): string {
  assertInteger(amount);
  const perMajor = MINOR_UNITS_PER_MAJOR[currency];
  const digits = String(perMajor).length - 1;
  const sign = amount < 0 ? '-' : '';
  const absolute = Math.abs(amount);
  const major = Math.trunc(absolute / perMajor);
  const minor = String(absolute % perMajor).padStart(digits, '0');
  return `${sign}${major}.${minor}`;
}

/** Display string for people, e.g. 12345050 -> "₹1,23,450.50". */
export function formatAmount(amount: number, currency: Currency = Currency.INR): string {
  assertInteger(amount);
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency }).format(
    amount / MINOR_UNITS_PER_MAJOR[currency],
  );
}

function assertInteger(amount: number): void {
  if (!Number.isSafeInteger(amount)) {
    throw new RangeError(`Amount must be an integer in minor units, received ${amount}`);
  }
}
