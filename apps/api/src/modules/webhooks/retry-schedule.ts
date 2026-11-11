const MINUTE = 60;
const HOUR = 60 * MINUTE;

/**
 * Wait before each retry of a failed delivery. Short at first, for a receiver
 * that blipped; long at the end, for one that is down for a day. In total a
 * delivery is tried for a little under two days before it is given up on.
 */
const RETRY_DELAYS_SECONDS = [
  1 * MINUTE,
  5 * MINUTE,
  30 * MINUTE,
  2 * HOUR,
  6 * HOUR,
  12 * HOUR,
  24 * HOUR,
];

/** The first attempt plus one per retry delay. */
export const MAX_DELIVERY_ATTEMPTS = RETRY_DELAYS_SECONDS.length + 1;

/**
 * When to try again after `attemptsMade` failed attempts, or null if the
 * delivery has used all its attempts.
 */
export function nextAttemptAt(attemptsMade: number, now: Date): Date | null {
  const delay = RETRY_DELAYS_SECONDS[attemptsMade - 1];
  if (attemptsMade >= MAX_DELIVERY_ATTEMPTS || delay === undefined) {
    return null;
  }
  return new Date(now.getTime() + delay * 1000);
}
