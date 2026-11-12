export interface Product {
  id: string;
  name: string;
  description: string;
  /** Price in paise. */
  price: number;
}

export const PRODUCTS: Product[] = [
  { id: 'scarf', name: 'Cotton scarf', description: 'Hand-block printed, 180 cm.', price: 49_900 },
  { id: 'kurta', name: 'Linen kurta', description: 'Relaxed fit, natural dye.', price: 129_900 },
  { id: 'throw', name: 'Wool throw', description: 'Handwoven, 130 × 170 cm.', price: 250_000 },
];

/** How the shop learned an order was paid. */
export type PaidVia = 'webhook' | 'asking PayGate';

export interface ShopOrder {
  /** The PayGate order id, which doubles as the shop's own order number. */
  id: string;
  product: Product;
  placedAt: Date;
  paid: boolean;
  paidVia?: PaidVia;
}

/**
 * The shop's own record of what was ordered. A real shop keeps this in its
 * database; memory is enough to show the idea, and is emptied on restart.
 */
export class OrderStore {
  private readonly orders = new Map<string, ShopOrder>();
  private readonly handledEvents = new Set<string>();

  add(id: string, product: Product): ShopOrder {
    const order: ShopOrder = { id, product, placedAt: new Date(), paid: false };
    this.orders.set(id, order);
    return order;
  }

  get(id: string): ShopOrder | undefined {
    return this.orders.get(id);
  }

  list(): ShopOrder[] {
    return [...this.orders.values()].sort((a, b) => b.placedAt.getTime() - a.placedAt.getTime());
  }

  /** Marks an order paid. Returns false if this shop has no such order. */
  markPaid(id: string, via: PaidVia): boolean {
    const order = this.orders.get(id);
    if (!order) {
      return false;
    }
    if (!order.paid) {
      order.paid = true;
      order.paidVia = via;
    }
    return true;
  }

  /**
   * Remembers a webhook event. Returns false if it was seen before: PayGate
   * re-sends a webhook until it gets a success answer, so duplicates are normal.
   */
  claimEvent(eventId: string): boolean {
    if (this.handledEvents.has(eventId)) {
      return false;
    }
    this.handledEvents.add(eventId);
    return true;
  }
}
