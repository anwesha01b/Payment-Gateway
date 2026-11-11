import { MAX_DELIVERY_ATTEMPTS, nextAttemptAt } from './retry-schedule.js';

const now = new Date('2026-11-11T00:00:00Z');
const secondsUntil = (attemptsMade: number) => {
  const at = nextAttemptAt(attemptsMade, now);
  return at ? (at.getTime() - now.getTime()) / 1000 : null;
};

describe('webhook retry schedule', () => {
  it('waits longer after each failure', () => {
    const delays = [1, 2, 3, 4, 5, 6, 7].map(secondsUntil);
    expect(delays).toEqual([60, 300, 1800, 7200, 21600, 43200, 86400]);
  });

  it('gives up after the last attempt', () => {
    expect(MAX_DELIVERY_ATTEMPTS).toBe(8);
    expect(secondsUntil(MAX_DELIVERY_ATTEMPTS)).toBeNull();
    expect(secondsUntil(MAX_DELIVERY_ATTEMPTS + 5)).toBeNull();
  });
});
