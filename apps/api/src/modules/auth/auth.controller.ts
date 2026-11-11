import { Body, Controller, Get, HttpCode, HttpStatus, Post, UseGuards } from '@nestjs/common';
import type { MerchantSession } from '../../common/http/request-auth.js';
import { AUTH_RATE_LIMIT, RateLimit } from '../../common/rate-limit/rate-limit.decorator.js';
import { ZodPipe } from '../../common/validation/zod.pipe.js';
import { type MerchantResponse, presentMerchant } from '../merchants/merchant.presenter.js';
import { type LoginInput, loginSchema, type SignupInput, signupSchema } from './auth.schemas.js';
import { type AuthResult, AuthService } from './auth.service.js';
import { CurrentSession, SessionGuard } from './session.guard.js';

interface AuthResponse {
  merchant: MerchantResponse;
  session: { token: string; expires_at: string };
}

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('signup')
  @RateLimit(AUTH_RATE_LIMIT)
  async signup(@Body(new ZodPipe(signupSchema)) body: SignupInput): Promise<AuthResponse> {
    return present(await this.auth.signup(body));
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @RateLimit(AUTH_RATE_LIMIT)
  async login(@Body(new ZodPipe(loginSchema)) body: LoginInput): Promise<AuthResponse> {
    return present(await this.auth.login(body));
  }

  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(SessionGuard)
  async logout(@CurrentSession() session: MerchantSession): Promise<void> {
    await this.auth.logout(session.token);
  }

  @Get('me')
  @UseGuards(SessionGuard)
  async me(@CurrentSession() session: MerchantSession): Promise<MerchantResponse> {
    return presentMerchant(await this.auth.getMerchant(session.merchantId));
  }
}

function present({ merchant, session }: AuthResult): AuthResponse {
  return {
    merchant: presentMerchant(merchant),
    session: { token: session.token, expires_at: session.expiresAt.toISOString() },
  };
}
