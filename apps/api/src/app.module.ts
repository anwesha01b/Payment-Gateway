import { type MiddlewareConsumer, Module, type NestModule } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { ApiExceptionFilter } from './common/errors/api-exception.filter.js';
import { CryptoModule } from './common/crypto/crypto.module.js';
import { RequestContextMiddleware } from './common/http/request-context.middleware.js';
import { IdempotencyModule } from './common/idempotency/idempotency.module.js';
import { RateLimitModule } from './common/rate-limit/rate-limit.module.js';
import { ConfigModule } from './config/config.module.js';
import { HealthModule } from './health/health.module.js';
import { PrismaModule } from './infra/prisma/prisma.module.js';
import { RedisModule } from './infra/redis/redis.module.js';
import { ApiKeysModule } from './modules/api-keys/api-keys.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { CheckoutModule } from './modules/checkout/checkout.module.js';
import { DashboardModule } from './modules/dashboard/dashboard.module.js';
import { DocsModule } from './modules/docs/docs.module.js';
import { EventsApiModule } from './modules/events/events-api.module.js';
import { EventsModule } from './modules/events/events.module.js';
import { MaintenanceModule } from './modules/maintenance/maintenance.module.js';
import { MerchantsModule } from './modules/merchants/merchants.module.js';
import { OrdersModule } from './modules/orders/orders.module.js';
import { PaymentsModule } from './modules/payments/payments.module.js';
import { ReconciliationModule } from './modules/reconciliation/reconciliation.module.js';
import { RefundsModule } from './modules/refunds/refunds.module.js';
import { WebhooksModule } from './modules/webhooks/webhooks.module.js';
import { ReceivingAccountsModule } from './modules/receiving-accounts/receiving-accounts.module.js';

@Module({
  imports: [
    // Infrastructure
    ConfigModule,
    PrismaModule,
    RedisModule,
    CryptoModule,
    RateLimitModule,
    IdempotencyModule,
    HealthModule,
    EventsModule,
    // Features
    MerchantsModule,
    AuthModule,
    ApiKeysModule,
    ReceivingAccountsModule,
    OrdersModule,
    PaymentsModule,
    ReconciliationModule,
    RefundsModule,
    EventsApiModule,
    CheckoutModule,
    DashboardModule,
    DocsModule,
    WebhooksModule,
    MaintenanceModule,
  ],
  providers: [{ provide: APP_FILTER, useClass: ApiExceptionFilter }],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestContextMiddleware).forRoutes('*path');
  }
}
