import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { type ApiErrorBody, ErrorCode } from '@paygate/shared';
import type { Request, Response } from 'express';
import { REQUEST_ID_HEADER } from '../http/request-context.middleware.js';
import { ApiError } from './api-error.js';

const CODE_BY_STATUS: Partial<Record<number, ErrorCode>> = {
  [HttpStatus.BAD_REQUEST]: ErrorCode.BadRequest,
  [HttpStatus.UNAUTHORIZED]: ErrorCode.Authentication,
  [HttpStatus.FORBIDDEN]: ErrorCode.Forbidden,
  [HttpStatus.NOT_FOUND]: ErrorCode.NotFound,
  [HttpStatus.CONFLICT]: ErrorCode.Conflict,
  [HttpStatus.TOO_MANY_REQUESTS]: ErrorCode.RateLimit,
  [HttpStatus.SERVICE_UNAVAILABLE]: ErrorCode.ServiceUnavailable,
};

interface NormalizedError {
  status: number;
  code: ErrorCode;
  description: string;
  field?: string;
}

/** Converts anything thrown during a request into the one documented error shape. */
@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(ApiExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();
    const error = normalize(exception);

    if (error.status >= HttpStatus.INTERNAL_SERVER_ERROR) {
      this.logger.error(
        `${request.method} ${request.originalUrl} failed`,
        exception instanceof Error ? exception.stack : String(exception),
      );
    }

    const requestId = response.getHeader(REQUEST_ID_HEADER);
    const body: ApiErrorBody = {
      error: {
        code: error.code,
        description: error.description,
        ...(error.field ? { field: error.field } : {}),
        ...(typeof requestId === 'string' ? { request_id: requestId } : {}),
      },
    };
    response.status(error.status).json(body);
  }
}

export function normalize(exception: unknown): NormalizedError {
  if (exception instanceof ApiError) {
    return {
      status: exception.status,
      code: exception.code,
      description: exception.message,
      field: exception.field,
    };
  }

  if (exception instanceof HttpException) {
    const status = exception.getStatus();
    const isClientError = status < HttpStatus.INTERNAL_SERVER_ERROR;
    return {
      status,
      code: CODE_BY_STATUS[status] ?? (isClientError ? ErrorCode.BadRequest : ErrorCode.Server),
      // Framework messages for client errors are safe to show; server ones are not.
      description: isClientError ? exception.message : 'Something went wrong on our side',
    };
  }

  // Unknown failure: never leak internals to the caller.
  return {
    status: HttpStatus.INTERNAL_SERVER_ERROR,
    code: ErrorCode.Server,
    description: 'Something went wrong on our side',
  };
}
