import { Injectable } from '@nestjs/common';
import { buildUpiLink } from '@paygate/shared';
import QRCode from 'qrcode';
import {
  Mode,
  type Order,
  type Payment,
  PaymentMethod,
  PaymentStatus,
} from '../../generated/prisma/client.js';
import { hasExpired } from '../orders/order.presenter.js';
import { ReceivingAccountsService } from '../receiving-accounts/receiving-accounts.service.js';

interface InstructionsBase {
  payee_name: string;
  /** Identifies this payment in the bank records of both sides. */
  reference: string;
  expires_at: string;
  /** True in test mode: the payee is not real and no money can move. */
  sandbox: boolean;
}

export interface UpiInstructions extends InstructionsBase {
  type: 'upi_payment';
  payee_vpa: string;
  /** Opens the customer's UPI app with the payment pre-filled. */
  upi_link: string;
  /** The same link as a QR code, ready to use as an image `src`. */
  qr_image: string;
}

export interface BankTransferInstructions extends InstructionsBase {
  type: 'bank_transfer';
  account_number: string;
  ifsc: string;
}

/** What the customer must do to pay. */
export type PaymentInstructions = UpiInstructions | BankTransferInstructions;

/** Test-mode payee. Deliberately not a real UPI id or bank account. */
const SANDBOX_PAYEE = {
  name: 'PayGate Sandbox',
  vpa: 'sandbox@paygate',
  accountNumber: '000000000000',
  ifsc: 'PAYG0000001',
};

const ID_PREFIX_SEPARATOR = '_';

@Injectable()
export class PaymentInstructionsService {
  constructor(private readonly accounts: ReceivingAccountsService) {}

  /** Null once there is nothing left for the customer to do (paid, failed, expired). */
  async build(payment: Payment, order: Order): Promise<PaymentInstructions | null> {
    if (payment.status !== PaymentStatus.created || hasExpired(order)) {
      return null;
    }
    const payee = await this.resolvePayee(payment);
    const base: InstructionsBase = {
      payee_name: payee.name,
      // The id without its "pay_" prefix: UPI references allow letters and digits only.
      reference: payment.id.slice(payment.id.indexOf(ID_PREFIX_SEPARATOR) + 1),
      expires_at: order.expiresAt.toISOString(),
      sandbox: payment.mode === Mode.test,
    };

    if (payment.method === PaymentMethod.upi) {
      const upiLink = buildUpiLink({
        vpa: payee.vpa,
        payeeName: payee.name,
        amount: payment.amount,
        reference: base.reference,
        note: `Order ${order.receipt ?? order.id}`,
      });
      return {
        type: 'upi_payment',
        ...base,
        payee_vpa: payee.vpa,
        upi_link: upiLink,
        qr_image: await toQrImage(upiLink),
      };
    }

    return {
      type: 'bank_transfer',
      ...base,
      account_number: payee.accountNumber,
      ifsc: payee.ifsc,
    };
  }

  private async resolvePayee(payment: Payment): Promise<typeof SANDBOX_PAYEE> {
    if (payment.mode === Mode.test) {
      return SANDBOX_PAYEE;
    }
    const account = payment.receivingAccountId
      ? await this.accounts.findById(payment.merchantId, payment.receivingAccountId)
      : null;
    if (!account) {
      throw new Error(`Live payment ${payment.id} has no receiving account`);
    }
    return {
      name: account.payeeName,
      vpa: account.vpa ?? '',
      accountNumber: account.accountNumberEncrypted
        ? this.accounts.revealAccountNumber(account)
        : '',
      ifsc: account.ifsc ?? '',
    };
  }
}

async function toQrImage(content: string): Promise<string> {
  const svg = await QRCode.toString(content, { type: 'svg', errorCorrectionLevel: 'M', margin: 2 });
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
}
