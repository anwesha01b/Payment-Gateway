import type { Prisma } from '../../generated/prisma/client.js';

/**
 * Takes a row lock on the order until the transaction ends. Everything that
 * changes an order or one of its payments or refunds takes this lock first, so
 * such changes happen one at a time per order and none acts on stale data.
 */
export async function lockOrder(tx: Prisma.TransactionClient, orderId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderId} FOR UPDATE`;
}
