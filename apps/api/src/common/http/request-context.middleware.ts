import { randomUUID } from 'node:crypto';
import { Injectable, Logger, type NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

export const REQUEST_ID_HEADER = 'x-request-id';

const SAFE_REQUEST_ID = /^[\w-]{8,64}$/;

/**
 * Gives every request an id (reusing a well-formed one from the caller or a proxy),
 * returns it in the response header, and logs one line when the response finishes.
 */
@Injectable()
export class RequestContextMiddleware implements NestMiddleware {
  private readonly logger = new Logger('Http');

  use(request: Request, response: Response, next: NextFunction): void {
    const incoming = request.header(REQUEST_ID_HEADER);
    const requestId = incoming && SAFE_REQUEST_ID.test(incoming) ? incoming : randomUUID();
    response.setHeader(REQUEST_ID_HEADER, requestId);

    const startedAt = process.hrtime.bigint();
    response.on('finish', () => {
      const durationMs = Number(process.hrtime.bigint() - startedAt) / 1e6;
      // The path is logged without its query string, which may carry customer data.
      const path = request.originalUrl.split('?', 1)[0];
      this.logger.log(
        `${request.method} ${path} ${response.statusCode} ${durationMs.toFixed(1)}ms request_id=${requestId}`,
      );
    });

    next();
  }
}
