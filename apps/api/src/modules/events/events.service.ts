import { Injectable } from '@nestjs/common';
import { type EventType, generateId, IdPrefix } from '@paygate/shared';
import type { Mode, Prisma } from '../../generated/prisma/client.js';

export interface NewEvent {
  merchantId: string;
  mode: Mode;
  type: EventType;
  /** The resource as the API presents it, at the moment of the change. */
  payload: object;
}

/**
 * The write side of the transactional outbox. An event is always recorded
 * through the caller's open transaction, so it is committed together with the
 * change it describes or not at all. Delivery to merchants happens separately.
 */
@Injectable()
export class EventsService {
  async record(tx: Prisma.TransactionClient, event: NewEvent): Promise<void> {
    await tx.event.create({
      data: {
        id: generateId(IdPrefix.Event),
        merchantId: event.merchantId,
        mode: event.mode,
        type: event.type,
        payload: event.payload as Prisma.InputJsonObject,
      },
    });
  }
}
