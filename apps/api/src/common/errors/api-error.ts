import { HttpStatus } from '@nestjs/common';
import { ErrorCode } from '@paygate/shared';

/**
 * The error every module throws for a failure the caller should be told about.
 * The global filter turns it into the standard error response.
 */
export class ApiError extends Error {
  constructor(
    readonly status: HttpStatus,
    readonly code: ErrorCode,
    description: string,
    readonly field?: string,
  ) {
    super(description);
    this.name = 'ApiError';
  }

  static badRequest(description: string, field?: string): ApiError {
    return new ApiError(HttpStatus.BAD_REQUEST, ErrorCode.BadRequest, description, field);
  }

  static unauthenticated(description = 'Authentication failed'): ApiError {
    return new ApiError(HttpStatus.UNAUTHORIZED, ErrorCode.Authentication, description);
  }

  static forbidden(description = 'You are not allowed to do this'): ApiError {
    return new ApiError(HttpStatus.FORBIDDEN, ErrorCode.Forbidden, description);
  }

  static notFound(description: string): ApiError {
    return new ApiError(HttpStatus.NOT_FOUND, ErrorCode.NotFound, description);
  }

  static conflict(description: string, field?: string): ApiError {
    return new ApiError(HttpStatus.CONFLICT, ErrorCode.Conflict, description, field);
  }

  static rateLimited(description = 'Too many requests. Please retry later.'): ApiError {
    return new ApiError(HttpStatus.TOO_MANY_REQUESTS, ErrorCode.RateLimit, description);
  }
}
