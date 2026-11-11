import { Injectable } from '@nestjs/common';
import { sha256 } from '../../common/crypto/hash.js';
import { ApiError } from '../../common/errors/api-error.js';
import {
  type RateLimitRule,
  RateLimiterService,
} from '../../common/rate-limit/rate-limiter.service.js';
import type { Merchant } from '../../generated/prisma/client.js';
import { MerchantsService } from '../merchants/merchants.service.js';
import type { LoginInput, SignupInput } from './auth.schemas.js';
import { PasswordHasher } from './password-hasher.js';
import { type IssuedSession, SessionService } from './session.service.js';

export interface AuthResult {
  merchant: Merchant;
  session: IssuedSession;
}

/** Caps guesses against one account, however many addresses they come from. */
const LOGIN_ATTEMPTS_PER_ACCOUNT: RateLimitRule = { limit: 10, windowSeconds: 15 * 60 };

const INVALID_CREDENTIALS = 'Invalid email or password';

@Injectable()
export class AuthService {
  // Verified against when the email is unknown, so that case takes as long as a
  // wrong password and response time does not reveal which emails are registered.
  private decoyHash?: Promise<string>;

  constructor(
    private readonly merchants: MerchantsService,
    private readonly passwords: PasswordHasher,
    private readonly sessions: SessionService,
    private readonly limiter: RateLimiterService,
  ) {}

  async signup(input: SignupInput): Promise<AuthResult> {
    const merchant = await this.merchants.create({
      name: input.name,
      email: input.email,
      passwordHash: await this.passwords.hash(input.password),
    });
    return { merchant, session: await this.sessions.create(merchant.id) };
  }

  async login(input: LoginInput): Promise<AuthResult> {
    const attempts = await this.limiter.consume(
      `login:${sha256(input.email)}`,
      LOGIN_ATTEMPTS_PER_ACCOUNT,
    );
    if (!attempts.allowed) {
      throw ApiError.rateLimited('Too many login attempts for this account. Try again later.');
    }

    const merchant = await this.merchants.findByEmail(input.email);
    const passwordHash = merchant?.passwordHash ?? (await this.getDecoyHash());
    const passwordMatches = await this.passwords.verify(input.password, passwordHash);
    if (!merchant || !passwordMatches) {
      // One message for both cases: do not confirm whether the email exists.
      throw ApiError.unauthenticated(INVALID_CREDENTIALS);
    }
    return { merchant, session: await this.sessions.create(merchant.id) };
  }

  logout(token: string): Promise<void> {
    return this.sessions.revoke(token);
  }

  async getMerchant(merchantId: string): Promise<Merchant> {
    const merchant = await this.merchants.findById(merchantId);
    if (!merchant) {
      throw ApiError.unauthenticated('Session is invalid or has expired');
    }
    return merchant;
  }

  private getDecoyHash(): Promise<string> {
    this.decoyHash ??= this.passwords.hash('decoy-password-never-matches');
    return this.decoyHash;
  }
}
