import { z } from 'zod';
import { paginationFields } from '../../common/pagination/pagination.js';
import { PaymentMethod } from '../../generated/prisma/client.js';

/** Methods a merchant can start a payment with. */
const creatableMethods = [PaymentMethod.upi, PaymentMethod.bank_transfer] as const;
export type CreatablePaymentMethod = (typeof creatableMethods)[number];

export const createPaymentSchema = z.strictObject({
  method: z.enum(creatableMethods, 'method must be "upi" or "bank_transfer"'),
});

export const listPaymentsSchema = z.strictObject({
  ...paginationFields,
  order_id: z.string().max(64).optional(),
});

export type CreatePaymentInput = z.output<typeof createPaymentSchema>;
export type ListPaymentsQuery = z.output<typeof listPaymentsSchema>;
