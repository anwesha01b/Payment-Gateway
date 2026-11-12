/** Base class of everything this library throws. */
export class PayGateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}

/**
 * The API answered with an error. `code` is stable and safe to branch on;
 * `message` is written for people and may change.
 */
export class PayGateApiError extends PayGateError {
  constructor(
    message: string,
    /** HTTP status of the response. */
    readonly status: number,
    /** For example `BAD_REQUEST_ERROR`, `NOT_FOUND_ERROR` or `CONFLICT_ERROR`. */
    readonly code: string,
    /** The request field the error is about, when there is one. */
    readonly field?: string,
    /** Quote this when asking for help with a failed request. */
    readonly requestId?: string,
  ) {
    super(message);
  }
}

/** The API could not be reached, or did not answer in time, after all retries. */
export class PayGateConnectionError extends PayGateError {
  constructor(
    message: string,
    readonly cause?: unknown,
  ) {
    super(message);
  }
}

/** A webhook's signature did not check out. Do not act on the request. */
export class PayGateSignatureError extends PayGateError {}
