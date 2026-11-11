import {
  type CanActivate,
  createParamDecorator,
  type ExecutionContext,
  Injectable,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { ApiError } from '../../common/errors/api-error.js';
import type { ApiCaller } from '../../common/http/request-auth.js';
import { API_KEY_RATE_LIMIT } from '../../common/rate-limit/rate-limit.decorator.js';
import { enforceRateLimit } from '../../common/rate-limit/rate-limit.guard.js';
import { RateLimiterService } from '../../common/rate-limit/rate-limiter.service.js';
import { ApiKeysService } from './api-keys.service.js';
import { parseBasicAuth } from './basic-auth.js';

/**
 * Protects the merchant-facing API. Merchants' servers authenticate with HTTP
 * basic auth: key id as the username, key secret as the password.
 */
@Injectable()
export class ApiKeyGuard implements CanActivate {
  private readonly logger = new Logger(ApiKeyGuard.name);

  constructor(
    private readonly apiKeys: ApiKeysService,
    private readonly limiter: RateLimiterService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const request = http.getRequest<Request>();

    const credentials = parseBasicAuth(request.header('authorization'));
    if (!credentials) {
      throw ApiError.unauthenticated('Provide your API key id and secret using HTTP basic auth');
    }
    const apiKey = await this.apiKeys.authenticate(credentials.username, credentials.password);
    if (!apiKey) {
      throw ApiError.unauthenticated('Invalid API key');
    }

    const usage = await this.limiter.consume(`key:${apiKey.id}`, API_KEY_RATE_LIMIT);
    enforceRateLimit(http.getResponse<Response>(), usage);

    // Bookkeeping only: the request must not wait for it or fail because of it.
    this.apiKeys.recordUse(apiKey).catch((error: unknown) => {
      this.logger.warn(`Could not record API key use: ${String(error)}`);
    });

    request.apiCaller = { merchantId: apiKey.merchantId, apiKeyId: apiKey.id, mode: apiKey.mode };
    return true;
  }
}

/** Injects the authenticated API caller. Use only on routes behind `ApiKeyGuard`. */
export const CurrentApiCaller = createParamDecorator(
  (_data: unknown, context: ExecutionContext): ApiCaller => {
    const caller = context.switchToHttp().getRequest<Request>().apiCaller;
    if (!caller) {
      throw new Error('CurrentApiCaller used on a route without ApiKeyGuard');
    }
    return caller;
  },
);
