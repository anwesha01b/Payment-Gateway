/** One credit line from the merchant's bank statement. */
export interface StatementEntry {
  /** Amount credited, in paise. */
  amount: number;
  /** The bank reference number, if the statement has it in its own column. */
  utr?: string;
  /** The statement's free-text narration, e.g. "UPI/412345678901/Order INV-42/ravi@ybl". */
  description?: string;
}

export interface MatchClues {
  /** Values that may be a payment's bank reference number (upper-cased). */
  utrs: string[];
  /** Values that may be a payment's own reference: its id without the `pay_` prefix. */
  references: string[];
}

const MIN_UTR_LENGTH = 10;
const MAX_UTR_LENGTH = 22;
const PAYMENT_REFERENCE_LENGTH = 16;
const NON_ALPHANUMERIC = /[^A-Za-z0-9]+/;

/**
 * Pulls out of a statement line everything that could identify a payment.
 *
 * Banks format narrations differently, so nothing is assumed about their layout:
 * every run of letters and digits of a plausible length is treated as a candidate.
 * A wrong candidate is harmless, because a match must also agree on the amount.
 */
export function extractClues(entry: StatementEntry): MatchClues {
  const words = (entry.description ?? '').split(NON_ALPHANUMERIC);

  const utrs = new Set<string>();
  if (entry.utr) {
    utrs.add(entry.utr.toUpperCase());
  }
  for (const word of words) {
    if (word.length >= MIN_UTR_LENGTH && word.length <= MAX_UTR_LENGTH) {
      utrs.add(word.toUpperCase());
    }
  }

  const references = new Set(words.filter((word) => word.length === PAYMENT_REFERENCE_LENGTH));

  return { utrs: [...utrs], references: [...references] };
}
