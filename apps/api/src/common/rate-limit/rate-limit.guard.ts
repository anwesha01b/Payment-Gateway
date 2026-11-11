import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { ApiError } from '../errors/api-error.js';
import {
  DEFAULT_RATE_LIMIT,
  type NamedRateLimit,
  RATE_LIMIT_METADATA,
  SKIP_RATE_LIMIT_METADATA,
} from './rate-limit.decorator.js';
import { type RateLimitResult, RateLimiterService } from './rate-limiter.service.js';

/** Global guard: limits each client address, before any authentication runs. */
@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly limiter: RateLimiterService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(SKIP_RATE_LIMIT_METADATA, targets)) {
      return true;
    }
    const rule =
      this.reflector.getAllAndOverride<NamedRateLimit>(RATE_LIMIT_METADATA, targets) ??
      DEFAULT_RATE_LIMIT;

    const http = context.switchToHttp();
    const request = http.getRequest<Request>();
    const result = await this.limiter.consume(`ip:${rule.name}:${request.ip}`, rule);
    enforceRateLimit(http.getResponse<Response>(), result);
    return true;
  }
}

/** Writes the standard rate-limit headers and rejects the request when over the limit. */
export function enforceRateLimit(response: Response, result: RateLimitResult): void {
  response.setHeader('RateLimit-Limit', result.limit);
  response.setHeader('RateLimit-Remaining', result.remaining);
  response.setHeader('RateLimit-Reset', result.resetSeconds);
  if (!result.allowed) {
    response.setHeader('Retry-After', result.resetSeconds);
    throw ApiError.rateLimited();
  }
}
