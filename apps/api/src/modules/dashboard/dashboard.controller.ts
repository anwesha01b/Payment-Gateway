import { Controller, Get, UseGuards } from '@nestjs/common';
import type { ApiCaller } from '../../common/http/request-auth.js';
import { OrderStatus, PaymentStatus, RefundStatus } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { CurrentApiCaller, MerchantApiGuard } from '../api-keys/merchant-api.guard.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const WINDOW_DAYS = 30;

interface Summary {
  /** How far back the "captured" figures look. */
  window_days: number;
  captured: { count: number; amount: number };
  /** Payments customers say they made, waiting for the merchant to check. */
  pending_verification: { count: number; amount: number };
  /** Orders still open and unpaid. */
  open_orders: { count: number; amount: number };
  /** Refunds recorded but not yet sent by the merchant. */
  pending_refunds: { count: number; amount: number };
}

/** The numbers on the dashboard's first screen, for the caller's mode. */
@Controller('dashboard')
@UseGuards(MerchantApiGuard)
export class DashboardController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('summary')
  async summary(@CurrentApiCaller() caller: ApiCaller): Promise<Summary> {
    const scope = { merchantId: caller.merchantId, mode: caller.mode };
    const now = new Date();
    const total = { _count: true, _sum: { amount: true } } as const;

    const [captured, pending, open, refunds] = await Promise.all([
      this.prisma.payment.aggregate({
        where: {
          ...scope,
          status: PaymentStatus.captured,
          capturedAt: { gte: new Date(now.getTime() - WINDOW_DAYS * DAY_MS) },
        },
        ...total,
      }),
      this.prisma.payment.aggregate({
        where: { ...scope, status: PaymentStatus.pending_verification },
        ...total,
      }),
      this.prisma.order.aggregate({
        where: {
          ...scope,
          status: { in: [OrderStatus.created, OrderStatus.attempted] },
          expiresAt: { gt: now },
        },
        ...total,
      }),
      this.prisma.refund.aggregate({
        where: { ...scope, status: RefundStatus.pending },
        ...total,
      }),
    ]);

    const present = (result: { _count: number; _sum: { amount: number | null } }) => ({
      count: result._count,
      amount: result._sum.amount ?? 0,
    });
    return {
      window_days: WINDOW_DAYS,
      captured: present(captured),
      pending_verification: present(pending),
      open_orders: present(open),
      pending_refunds: present(refunds),
    };
  }
}
