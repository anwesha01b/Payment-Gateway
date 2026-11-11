import { z } from 'zod';
import { paginationFields } from '../../common/pagination/pagination.js';
import { PaymentMethod, PaymentStatus } from '../../generated/prisma/client.js';

/** Methods a merchant can start a payment with. */
const creatableMethods = [PaymentMethod.upi, PaymentMethod.bank_transfer] as const;
export type CreatablePaymentMethod = (typeof creatableMethods)[number];

export const createPaymentSchema = z.strictObject({
  method: z.enum(creatableMethods, 'method must be "upi" or "bank_transfer"'),
});

/** A bank reference number: a 12-digit UPI RRN, or a longer NEFT/IMPS/RTGS reference. */
export const utrField = z
  .string('utr is required')
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9]{10,22}$/, 'utr must be 10 to 22 letters or digits');

export const submitUtrSchema = z.strictObject({ utr: utrField });

export const confirmPaymentSchema = z.strictObject({ utr: utrField.optional() });

export const rejectPaymentSchema = z.strictObject({
  reason: z.string().trim().min(1).max(200, 'reason must be at most 200 characters').optional(),
});

export const simulatePaymentSchema = z.strictObject({
  outcome: z.enum(['success', 'failure'], 'outcome must be "success" or "failure"'),
});

export const listPaymentsSchema = z.strictObject({
  ...paginationFields,
  order_id: z.string().max(64).optional(),
  status: z.enum(PaymentStatus, 'status is not a payment status').optional(),
});

export type CreatePaymentInput = z.output<typeof createPaymentSchema>;
export type SubmitUtrInput = z.output<typeof submitUtrSchema>;
export type ConfirmPaymentInput = z.output<typeof confirmPaymentSchema>;
export type RejectPaymentInput = z.output<typeof rejectPaymentSchema>;
export type SimulatePaymentInput = z.output<typeof simulatePaymentSchema>;
export type ListPaymentsQuery = z.output<typeof listPaymentsSchema>;
