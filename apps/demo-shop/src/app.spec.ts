import { createHmac } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { PayGate } from '@paygate/node';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from './app.ts';
import type { Config } from './config.ts';
import { OrderStore } from './store.ts';
import { escapeHtml } from './views.ts';

const WEBHOOK_SECRET = 'whsec_shop_test';
const ORDER_ID = 'order_9A33XWu170gUtm8k';

describe('demo shop', () => {
  let server: Server;
  let shop: string;
  let store: OrderStore;
  /** What PayGate would say the order's status is, if the shop asks. */
  let statusAtPayGate: 'created' | 'paid';
  const createOrder = vi.fn();
  const getOrder = vi.fn();

  beforeEach(async () => {
    store = new OrderStore();
    statusAtPayGate = 'created';
    createOrder.mockReset().mockResolvedValue({ id: ORDER_ID });
    getOrder
      .mockReset()
      .mockImplementation(async () => ({ id: ORDER_ID, status: statusAtPayGate }));

    // Stands in for the API; webhook verification is the SDK's real code.
    const paygate = {
      orders: { create: createOrder, get: getOrder },
      webhooks: PayGate.webhooks,
    } as unknown as PayGate;

    const config: Config = {
      keyId: 'pg_test_x',
      keySecret: 'x',
      webhookSecret: WEBHOOK_SECRET,
      apiUrl: 'http://api.invalid',
      checkoutUrl: 'http://checkout.example',
      shopUrl: 'http://shop.example',
      port: 0,
    };
    server = createServer(createApp(config, paygate, store));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    shop = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  const buy = (body: string) =>
    fetch(`${shop}/buy`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body,
      redirect: 'manual',
    });

  function sendWebhook(event: object, secret = WEBHOOK_SECRET) {
    const body = JSON.stringify(event);
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
    return fetch(`${shop}/webhooks/paygate`, {
      method: 'POST',
      headers: { 'paygate-signature': `t=${timestamp},v1=${signature}` },
      body,
    });
  }

  const orderPaid = (id = 'evt_1') => ({
    id,
    type: 'order.paid',
    mode: 'test',
    created_at: new Date().toISOString(),
    data: { id: ORDER_ID, status: 'paid' },
  });

  describe('buying', () => {
    it('creates the order at the catalogue price and sends the customer to the checkout', async () => {
      const response = await buy('product=kurta&flow=redirect');

      expect(response.status).toBe(303);
      expect(response.headers.get('location')).toBe(`http://checkout.example/pay/${ORDER_ID}`);
      expect(createOrder).toHaveBeenCalledWith(
        expect.objectContaining({ amount: 129_900, callback_url: 'http://shop.example/thanks' }),
      );
      expect(store.get(ORDER_ID)).toMatchObject({ paid: false });
    });

    it('ignores a price sent by the browser', async () => {
      await buy('product=kurta&flow=redirect&amount=1&price=1');
      expect(createOrder.mock.calls[0]![0].amount).toBe(129_900);
    });

    it('keeps the customer on the shop for the embedded flow', async () => {
      const response = await buy('product=scarf&flow=embed');
      expect(response.headers.get('location')).toBe(`/pay?order_id=${ORDER_ID}`);

      const page = await (await fetch(`${shop}/pay?order_id=${ORDER_ID}`)).text();
      expect(page).toContain('http://checkout.example/checkout.js');
      expect(page).toContain(`orderId: "${ORDER_ID}"`);
    });

    it('refuses a product that does not exist', async () => {
      expect((await buy('product=yacht')).status).toBe(400);
      expect(createOrder).not.toHaveBeenCalled();
    });
  });

  describe('the thank-you page', () => {
    beforeEach(async () => {
      await buy('product=kurta&flow=redirect');
    });

    it('does not believe status=paid in the address', async () => {
      const response = await fetch(`${shop}/thanks?order_id=${ORDER_ID}&status=paid`);
      const page = await response.text();

      expect(page).toContain('We have not received your payment yet');
      expect(store.get(ORDER_ID)?.paid).toBe(false);
      expect(getOrder).toHaveBeenCalledWith(ORDER_ID);
    });

    it('shows the order as paid once PayGate itself says so', async () => {
      statusAtPayGate = 'paid';
      const page = await (await fetch(`${shop}/thanks?order_id=${ORDER_ID}`)).text();

      expect(page).toContain('Your order is paid');
      expect(store.get(ORDER_ID)).toMatchObject({ paid: true, paidVia: 'asking PayGate' });
    });

    it('answers 404 for an order the shop never created', async () => {
      const response = await fetch(`${shop}/thanks?order_id=order_0000000000000000&status=paid`);
      expect(response.status).toBe(404);
      expect(getOrder).not.toHaveBeenCalled();
    });
  });

  describe('webhooks', () => {
    beforeEach(async () => {
      await buy('product=kurta&flow=redirect');
    });

    it('marks the order paid on a genuine order.paid webhook', async () => {
      expect((await sendWebhook(orderPaid())).status).toBe(200);
      expect(store.get(ORDER_ID)).toMatchObject({ paid: true, paidVia: 'webhook' });

      // The thank-you page then needs no call to PayGate at all.
      const page = await (await fetch(`${shop}/thanks?order_id=${ORDER_ID}`)).text();
      expect(page).toContain('Your order is paid');
      expect(getOrder).not.toHaveBeenCalled();
    });

    it('rejects a webhook signed with the wrong secret and changes nothing', async () => {
      expect((await sendWebhook(orderPaid(), 'whsec_attacker')).status).toBe(400);
      expect(store.get(ORDER_ID)?.paid).toBe(false);
    });

    it('rejects a webhook with no signature', async () => {
      const response = await fetch(`${shop}/webhooks/paygate`, {
        method: 'POST',
        body: JSON.stringify(orderPaid()),
      });
      expect(response.status).toBe(400);
      expect(store.get(ORDER_ID)?.paid).toBe(false);
    });

    it('accepts a repeated webhook without acting twice', async () => {
      const markPaid = vi.spyOn(store, 'markPaid');
      expect((await sendWebhook(orderPaid('evt_same'))).status).toBe(200);
      expect((await sendWebhook(orderPaid('evt_same'))).status).toBe(200);
      expect(markPaid).toHaveBeenCalledTimes(1);
    });

    it('acknowledges event types it does not act on', async () => {
      const response = await sendWebhook({ ...orderPaid('evt_2'), type: 'payment.failed' });
      expect(response.status).toBe(200);
      expect(store.get(ORDER_ID)?.paid).toBe(false);
    });
  });

  it('lists the shop’s orders and serves the catalogue', async () => {
    await buy('product=throw&flow=redirect');
    expect(await (await fetch(`${shop}/orders`)).text()).toContain('Wool throw');
    expect(await (await fetch(shop)).text()).toContain('Linen kurta');
    expect((await fetch(`${shop}/nope`)).status).toBe(404);
  });
});

describe('escapeHtml', () => {
  it('neutralises markup', () => {
    expect(escapeHtml(`<script>alert("x")</script> & 'y'`)).toBe(
      '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;y&#39;',
    );
  });
});
