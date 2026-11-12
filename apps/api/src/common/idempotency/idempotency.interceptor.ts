import {
  type CallHandler,
  type ExecutionContext,
  Injectable,
  type NestInterceptor,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { catchError, concatMap, from, type Observable, of, switchMap, throwError } from 'rxjs';
import { sha256 } from '../crypto/hash.js';
import { ApiError } from '../errors/api-error.js';
import { IdempotencyService } from './idempotency.service.js';

export const IDEMPOTENCY_KEY_HEADER = 'idempotency-key';
export const IDEMPOTENT_REPLAYED_HEADER = 'idempotent-replayed';

const VALID_KEY = /^[\w-]{1,255}$/;

/**
 * Makes a write endpoint safe to retry. When the caller sends an `Idempotency-Key`
 * header, a repeat of the same request returns the original response and does
 * nothing else. Requests without the header behave normally.
 *
 * Use on routes behind `MerchantApiGuard`: keys are scoped to the merchant and mode.
 */
@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  constructor(private readonly idempotency: IdempotencyService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const http = context.switchToHttp();
    const request = http.getRequest<Request>();
    const key = request.header(IDEMPOTENCY_KEY_HEADER);
    const caller = request.apiCaller;
    if (key === undefined || !caller) {
      return next.handle();
    }
    if (!VALID_KEY.test(key)) {
      throw ApiError.badRequest(
        'Idempotency-Key must be 1 to 255 letters, digits, hyphens or underscores',
      );
    }

    const requestHash = sha256(
      JSON.stringify([request.method, request.originalUrl, request.body ?? null]),
    );

    return from(this.idempotency.begin(caller, key, requestHash)).pipe(
      switchMap((outcome) => {
        if (outcome.kind === 'replay') {
          http.getResponse<Response>().setHeader(IDEMPOTENT_REPLAYED_HEADER, 'true');
          return of(outcome.body);
        }
        return next.handle().pipe(
          concatMap(async (body: unknown) => {
            await this.idempotency.complete(caller, key, body);
            return body;
          }),
          catchError((error: unknown) =>
            from(this.idempotency.release(caller, key)).pipe(
              switchMap(() => throwError(() => error)),
            ),
          ),
        );
      }),
    );
  }
}
