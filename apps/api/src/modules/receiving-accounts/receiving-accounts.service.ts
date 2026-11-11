import { Injectable } from '@nestjs/common';
import { generateId, IdPrefix } from '@paygate/shared';
import { EncryptionService } from '../../common/crypto/encryption.service.js';
import { ApiError } from '../../common/errors/api-error.js';
import {
  type Prisma,
  type ReceivingAccount,
  ReceivingAccountType,
} from '../../generated/prisma/client.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import type { CreateReceivingAccountInput } from './receiving-accounts.schemas.js';

const MAX_ACTIVE_ACCOUNTS = 10;
const LAST_DIGITS_SHOWN = 4;

@Injectable()
export class ReceivingAccountsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly encryption: EncryptionService,
  ) {}

  create(merchantId: string, input: CreateReceivingAccountInput): Promise<ReceivingAccount> {
    return this.prisma.$transaction(async (tx) => {
      const active = await tx.receivingAccount.findMany({
        where: { merchantId, disabledAt: null },
      });
      if (active.length >= MAX_ACTIVE_ACCOUNTS) {
        throw ApiError.conflict(
          `You can have at most ${MAX_ACTIVE_ACCOUNTS} receiving accounts. Remove one first.`,
        );
      }
      if (
        input.type === ReceivingAccountType.upi &&
        active.some((account) => account.vpa === input.vpa)
      ) {
        throw ApiError.conflict('This UPI id is already one of your receiving accounts', 'vpa');
      }

      // The first account of each type becomes the default without being asked.
      const isFirstOfType = !active.some((account) => account.type === input.type);
      const isDefault = input.make_default || isFirstOfType;
      if (isDefault) {
        await clearDefault(tx, merchantId, input.type);
      }

      return tx.receivingAccount.create({
        data: {
          id: generateId(IdPrefix.ReceivingAccount),
          merchantId,
          payeeName: input.payee_name,
          isDefault,
          ...this.accountDetails(input),
        },
      });
    });
  }

  list(merchantId: string): Promise<ReceivingAccount[]> {
    return this.prisma.receivingAccount.findMany({
      where: { merchantId, disabledAt: null },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
    });
  }

  makeDefault(merchantId: string, id: string): Promise<ReceivingAccount> {
    return this.prisma.$transaction(async (tx) => {
      const account = await findActive(tx, merchantId, id);
      await clearDefault(tx, merchantId, account.type);
      return tx.receivingAccount.update({ where: { id }, data: { isDefault: true } });
    });
  }

  /**
   * Stops new payments going to the account. The row is kept, not deleted:
   * past payments still refer to where their money went.
   */
  async remove(merchantId: string, id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const account = await findActive(tx, merchantId, id);
      await tx.receivingAccount.update({
        where: { id },
        data: { disabledAt: new Date(), isDefault: false },
      });
      if (!account.isDefault) {
        return;
      }
      // Hand the default to the newest remaining account of the same type, if any.
      const successor = await tx.receivingAccount.findFirst({
        where: { merchantId, type: account.type, disabledAt: null },
        orderBy: { createdAt: 'desc' },
      });
      if (successor) {
        await tx.receivingAccount.update({
          where: { id: successor.id },
          data: { isDefault: true },
        });
      }
    });
  }

  /** The account a new live payment of this type should be paid into, or null if none exists. */
  findForPayment(merchantId: string, type: ReceivingAccountType): Promise<ReceivingAccount | null> {
    return this.prisma.receivingAccount.findFirst({
      where: { merchantId, type, disabledAt: null },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
    });
  }

  /** Includes removed accounts: an existing payment keeps pointing at its account. */
  findById(merchantId: string, id: string): Promise<ReceivingAccount | null> {
    return this.prisma.receivingAccount.findFirst({ where: { id, merchantId } });
  }

  /** The full account number, which the customer needs in order to make a bank transfer. */
  revealAccountNumber(account: ReceivingAccount): string {
    if (!account.accountNumberEncrypted) {
      throw new Error(`Receiving account ${account.id} has no bank account number`);
    }
    return this.encryption.decrypt(account.accountNumberEncrypted);
  }

  private accountDetails(input: CreateReceivingAccountInput) {
    if (input.type === ReceivingAccountType.upi) {
      return { type: input.type, label: input.label ?? input.vpa, vpa: input.vpa };
    }
    const last4 = input.account_number.slice(-LAST_DIGITS_SHOWN);
    return {
      type: input.type,
      label: input.label ?? `Bank account ending ${last4}`,
      accountNumberEncrypted: this.encryption.encrypt(input.account_number),
      accountNumberLast4: last4,
      ifsc: input.ifsc,
    };
  }
}

async function findActive(
  tx: Prisma.TransactionClient,
  merchantId: string,
  id: string,
): Promise<ReceivingAccount> {
  // Scoped by merchant: another merchant's account id looks exactly like a missing one.
  const account = await tx.receivingAccount.findFirst({
    where: { id, merchantId, disabledAt: null },
  });
  if (!account) {
    throw ApiError.notFound('Receiving account not found');
  }
  return account;
}

async function clearDefault(
  tx: Prisma.TransactionClient,
  merchantId: string,
  type: ReceivingAccountType,
): Promise<void> {
  await tx.receivingAccount.updateMany({
    where: { merchantId, type, isDefault: true },
    data: { isDefault: false },
  });
}
