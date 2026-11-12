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
import { Mode } from '../../generated/prisma/client.js';
import { SessionService } from '../auth/session.service.js';
import { ApiKeysService } from './api-keys.service.js';
import { parseBasicAuth } from './basic-auth.js';

/** Which mode a dashboard session wants to work in. API keys carry their own mode. */
export const MODE_HEADER = 'x-paygate-mode';

const BEARER = /^Bearer (\S+)$/;

/**
 * Protects the merchant API: orders, payments, refunds and so on. Two kinds of
 * caller are accepted, and both end up as the same {@link ApiCaller}:
 *
 * - A merchant's server, with an API key over HTTP basic auth (key id as the
 *   username, secret as the password). The key decides the mode.
 * - The dashboard, with the signed-in merchant's session token as a bearer
 *   token. The dashboard says which mode it is showing in a header.
 */
@Injectable()
export class MerchantApiGuard implements CanActivate {
  private readonly logger = new Logger(MerchantApiGuard.name);

  constructor(
    private readonly apiKeys: ApiKeysService,
    private readonly sessions: SessionService,
    private readonly limiter: RateLimiterService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const request = http.getRequest<Request>();
    const authorization = request.header('authorization');

    const sessionToken = BEARER.exec(authorization ?? '')?.[1];
    const { caller, rateLimitKey } = sessionToken
      ? await this.authenticateSession(sessionToken, request.header(MODE_HEADER))
      : await this.authenticateApiKey(authorization);

    const usage = await this.limiter.consume(rateLimitKey, API_KEY_RATE_LIMIT);
    enforceRateLimit(http.getResponse<Response>(), usage);

    request.apiCaller = caller;
    return true;
  }

  private async authenticateApiKey(authorization: string | undefined) {
    const credentials = parseBasicAuth(authorization);
    if (!credentials) {
      throw ApiError.unauthenticated('Provide your API key id and secret using HTTP basic auth');
    }
    const apiKey = await this.apiKeys.authenticate(credentials.username, credentials.password);
    if (!apiKey) {
      throw ApiError.unauthenticated('Invalid API key');
    }
    // Bookkeeping only: the request must not wait for it or fail because of it.
    this.apiKeys.recordUse(apiKey).catch((error: unknown) => {
      this.logger.warn(`Could not record API key use: ${String(error)}`);
    });

    const caller: ApiCaller = {
      merchantId: apiKey.merchantId,
      apiKeyId: apiKey.id,
      mode: apiKey.mode,
    };
    return { caller, rateLimitKey: `key:${apiKey.id}` };
  }

  private async authenticateSession(token: string, requestedMode: string | undefined) {
    const merchantId = await this.sessions.resolve(token);
    if (!merchantId) {
      throw ApiError.unauthenticated('Session is invalid or has expired');
    }
    const mode = requestedMode ?? Mode.test;
    if (mode !== Mode.test && mode !== Mode.live) {
      throw ApiError.badRequest(`The ${MODE_HEADER} header must be "test" or "live"`);
    }
    const caller: ApiCaller = { merchantId, mode };
    return { caller, rateLimitKey: `session:${merchantId}` };
  }
}

/** Injects the authenticated caller. Use only on routes behind `MerchantApiGuard`. */
export const CurrentApiCaller = createParamDecorator(
  (_data: unknown, context: ExecutionContext): ApiCaller => {
    const caller = context.switchToHttp().getRequest<Request>().apiCaller;
    if (!caller) {
      throw new Error('CurrentApiCaller used on a route without MerchantApiGuard');
    }
    return caller;
  },
);
