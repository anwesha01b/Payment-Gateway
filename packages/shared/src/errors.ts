/**
 * Machine-readable error codes returned by the API. Merchants branch on these,
 * so existing values must never be renamed or reused.
 */
export const ErrorCode = {
  BadRequest: 'BAD_REQUEST_ERROR',
  Authentication: 'AUTHENTICATION_ERROR',
  Forbidden: 'FORBIDDEN_ERROR',
  NotFound: 'NOT_FOUND_ERROR',
  Conflict: 'CONFLICT_ERROR',
  RateLimit: 'RATE_LIMIT_ERROR',
  Server: 'SERVER_ERROR',
  ServiceUnavailable: 'SERVICE_UNAVAILABLE_ERROR',
} as const;

export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

/** The single error shape every API endpoint responds with. */
export interface ApiErrorBody {
  error: {
    code: ErrorCode;
    description: string;
    /** Request field the error refers to, when there is one. */
    field?: string;
    /** Echo of the `x-request-id` header, for support and log lookups. */
    request_id?: string;
  };
}
