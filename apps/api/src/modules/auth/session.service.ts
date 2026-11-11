import { Inject, Injectable } from '@nestjs/common';
import { randomToken } from '@paygate/shared';
import { sha256 } from '../../common/crypto/hash.js';
import { APP_CONFIG } from '../../config/config.module.js';
import type { AppConfig } from '../../config/env.js';
import { RedisService } from '../../infra/redis/redis.service.js';

export interface IssuedSession {
  token: string;
  expiresAt: Date;
}

const TOKEN_PREFIX = 'sess_';
const TOKEN_LENGTH = 40;

/**
 * Dashboard login sessions: opaque random tokens kept in Redis. Unlike a signed
 * token (JWT), a session can be revoked instantly by deleting its key.
 */
@Injectable()
export class SessionService {
  constructor(
    private readonly redis: RedisService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async create(merchantId: string): Promise<IssuedSession> {
    const token = `${TOKEN_PREFIX}${randomToken(TOKEN_LENGTH)}`;
    const ttl = this.config.SESSION_TTL_SECONDS;
    await this.redis.client.set(storageKey(token), merchantId, 'EX', ttl);
    return { token, expiresAt: new Date(Date.now() + ttl * 1000) };
  }

  /** The merchant id the token belongs to, or null if it is unknown or expired. */
  async resolve(token: string): Promise<string | null> {
    if (!token.startsWith(TOKEN_PREFIX)) {
      return null;
    }
    return this.redis.client.get(storageKey(token));
  }

  async revoke(token: string): Promise<void> {
    await this.redis.client.del(storageKey(token));
  }
}

// Only a hash of the token is stored, so reading Redis does not yield usable sessions.
function storageKey(token: string): string {
  return `session:${sha256(token)}`;
}
