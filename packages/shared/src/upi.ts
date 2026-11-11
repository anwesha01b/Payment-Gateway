import { Currency, toMajorUnitString } from './money.js';

/** A UPI id (virtual payment address), e.g. `ashatextiles@okhdfcbank`. */
const VPA = /^[a-zA-Z0-9][a-zA-Z0-9._-]{1,254}@[a-zA-Z][a-zA-Z0-9]{1,63}$/;

/** UPI limits the transaction reference to 35 letters and digits. */
const REFERENCE = /^[a-zA-Z0-9]{1,35}$/;

const MAX_NOTE_LENGTH = 50;

export function isValidVpa(vpa: string): boolean {
  return VPA.test(vpa);
}

export interface UpiPaymentRequest {
  /** The payee's UPI id: where the money goes. */
  vpa: string;
  payeeName: string;
  /** Amount in paise. */
  amount: number;
  /** Identifies this payment in the payer's and payee's records. */
  reference: string;
  /** Short text shown to the payer in their UPI app. */
  note?: string;
}

/**
 * Builds a `upi://pay` deep link. Opened on a phone it launches the payer's UPI
 * app with everything pre-filled; rendered as a QR code it can be scanned by any
 * UPI app. The money moves from the payer's bank straight to the payee's.
 */
export function buildUpiLink(request: UpiPaymentRequest): string {
  if (!isValidVpa(request.vpa)) {
    throw new RangeError(`Invalid UPI id: ${request.vpa}`);
  }
  if (!REFERENCE.test(request.reference)) {
    throw new RangeError('UPI reference must be 1 to 35 letters or digits');
  }

  const params: Array<[string, string]> = [
    ['pa', request.vpa],
    ['pn', request.payeeName],
    ['am', toMajorUnitString(request.amount, Currency.INR)],
    ['cu', Currency.INR],
    ['tr', request.reference],
  ];
  if (request.note) {
    params.push(['tn', request.note.slice(0, MAX_NOTE_LENGTH)]);
  }

  // Encoded by hand rather than with URLSearchParams, which writes spaces as "+";
  // several UPI apps show that "+" literally in the payee name.
  const query = params.map(([key, value]) => `${key}=${encode(value)}`).join('&');
  return `upi://pay?${query}`;
}

function encode(value: string): string {
  // "@" is left readable: it is safe in a query string and UPI apps expect it in `pa`.
  return encodeURIComponent(value).replaceAll('%40', '@');
}
