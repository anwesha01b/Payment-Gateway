const UNIQUE_CONSTRAINT_VIOLATION = 'P2002';

/** True when a write failed because it would duplicate a value in a unique column. */
export function isUniqueViolation(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === UNIQUE_CONSTRAINT_VIOLATION;
}
