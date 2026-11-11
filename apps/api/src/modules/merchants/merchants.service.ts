import { Injectable } from '@nestjs/common';
import { generateId, IdPrefix } from '@paygate/shared';
import { ApiError } from '../../common/errors/api-error.js';
import type { Merchant } from '../../generated/prisma/client.js';
import { isUniqueViolation } from '../../infra/prisma/errors.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';

export interface NewMerchant {
  name: string;
  email: string;
  passwordHash: string;
}

@Injectable()
export class MerchantsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(input: NewMerchant): Promise<Merchant> {
    try {
      return await this.prisma.merchant.create({
        data: { id: generateId(IdPrefix.Merchant), ...input },
      });
    } catch (error) {
      // Rely on the unique index rather than a check-then-insert, which two
      // simultaneous sign-ups with the same email would both pass.
      if (isUniqueViolation(error)) {
        throw ApiError.conflict('A merchant with this email already exists', 'email');
      }
      throw error;
    }
  }

  findByEmail(email: string): Promise<Merchant | null> {
    return this.prisma.merchant.findUnique({ where: { email } });
  }

  findById(id: string): Promise<Merchant | null> {
    return this.prisma.merchant.findUnique({ where: { id } });
  }
}
