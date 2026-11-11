import {
  type CanActivate,
  createParamDecorator,
  type ExecutionContext,
  Injectable,
} from '@nestjs/common';
import type { Request } from 'express';
import { ApiError } from '../../common/errors/api-error.js';
import type { MerchantSession } from '../../common/http/request-auth.js';
import { SessionService } from './session.service.js';

const BEARER = /^Bearer (\S+)$/;

/** Protects dashboard endpoints: requires `Authorization: Bearer <session token>`. */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(private readonly sessions: SessionService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    const token = BEARER.exec(request.header('authorization') ?? '')?.[1];
    if (!token) {
      throw ApiError.unauthenticated('Missing session token');
    }
    const merchantId = await this.sessions.resolve(token);
    if (!merchantId) {
      throw ApiError.unauthenticated('Session is invalid or has expired');
    }
    request.merchantSession = { merchantId, token };
    return true;
  }
}

/** Injects the signed-in merchant's session. Use only on routes behind `SessionGuard`. */
export const CurrentSession = createParamDecorator(
  (_data: unknown, context: ExecutionContext): MerchantSession => {
    const session = context.switchToHttp().getRequest<Request>().merchantSession;
    if (!session) {
      throw new Error('CurrentSession used on a route without SessionGuard');
    }
    return session;
  },
);
