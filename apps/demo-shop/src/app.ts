import type { IncomingMessage, ServerResponse } from 'node:http';
import { type PayGate, PayGateSignatureError, SIGNATURE_HEADER } from '@paygate/node';
import type { Config } from './config.ts';
import { type OrderStore, PRODUCTS } from './store.ts';
import * as views from './views.ts';

const MAX_BODY_BYTES = 1_000_000;

/**
 * The shop's request handler. Four things matter in a PayGate integration, and
 * each has a route here:
 *
 *   POST /buy               create an order on the server, send the customer to pay
 *   GET  /thanks            where the customer lands afterwards; never trusted by itself
 *   POST /webhooks/paygate  PayGate telling the server, with proof, that an order is paid
 *   GET  /orders            the shop's own records
 */
export function createApp(config: Config, paygate: PayGate, store: OrderStore) {
  async function buy(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const form = new URLSearchParams(await readBody(request));
    const product = PRODUCTS.find((candidate) => candidate.id === form.get('product'));
    if (!product) {
      return html(response, 400, views.message('Unknown product', 'That item is not in the shop.'));
    }

    // The amount comes from the shop's own catalogue, never from the browser.
    const order = await paygate.orders.create({
      amount: product.price,
      receipt: `${product.id}-${Date.now()}`,
      callback_url: `${config.shopUrl}/thanks`,
      notes: { product: product.id },
    });
    store.add(order.id, product);

    const next =
      form.get('flow') === 'embed'
        ? `/pay?order_id=${encodeURIComponent(order.id)}`
        : `${config.checkoutUrl}/pay/${order.id}`;
    redirect(response, next);
  }

  async function thanks(url: URL, response: ServerResponse): Promise<void> {
    // `order_id` in the address only says which order to look up. The address also
    // carries `status=paid`, which is ignored: anyone can type that.
    const order = store.get(url.searchParams.get('order_id') ?? '');
    if (!order) {
      return html(response, 404, views.message('Order not found', 'This shop has no such order.'));
    }
    if (!order.paid) {
      // The webhook usually arrives first. If it has not, ask PayGate directly.
      const latest = await paygate.orders.get(order.id);
      if (latest.status === 'paid') {
        store.markPaid(order.id, 'asking PayGate');
      }
    }
    html(response, 200, views.orderStatus(order));
  }

  async function webhook(request: IncomingMessage, response: ServerResponse): Promise<void> {
    // The body is kept exactly as received: the signature covers those bytes.
    const rawBody = await readBody(request);
    let event;
    try {
      event = paygate.webhooks.constructEvent<{ id: string }>(
        rawBody,
        request.headers[SIGNATURE_HEADER],
        config.webhookSecret,
      );
    } catch (error) {
      if (error instanceof PayGateSignatureError) {
        return text(response, 400, 'Invalid signature');
      }
      throw error;
    }

    if (store.claimEvent(event.id) && event.type === 'order.paid') {
      store.markPaid(event.data.id, 'webhook');
    }
    // Answer quickly and with success, or PayGate will send the event again.
    text(response, 200, 'ok');
  }

  return async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const url = new URL(request.url ?? '/', config.shopUrl);
    const route = `${request.method} ${url.pathname}`;
    try {
      switch (route) {
        case 'GET /':
          return html(response, 200, views.catalogue(PRODUCTS));
        case 'POST /buy':
          return await buy(request, response);
        case 'GET /pay': {
          const order = store.get(url.searchParams.get('order_id') ?? '');
          return order
            ? html(response, 200, views.embeddedCheckout(order, config.checkoutUrl))
            : html(response, 404, views.message('Order not found', 'This shop has no such order.'));
        }
        case 'GET /thanks':
          return await thanks(url, response);
        case 'POST /webhooks/paygate':
          return await webhook(request, response);
        case 'GET /orders':
          return html(response, 200, views.orderList(store.list()));
        default:
          return html(response, 404, views.message('Page not found', 'There is nothing here.'));
      }
    } catch (error) {
      console.error(`${route} failed:`, error);
      if (!response.headersSent) {
        html(
          response,
          502,
          views.message(
            'Something went wrong',
            'We could not reach the payment service. Please try again.',
          ),
        );
      }
    }
  };
}

function readBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    request.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('Request body too large'));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    request.on('error', reject);
  });
}

function html(response: ServerResponse, status: number, body: string): void {
  response.writeHead(status, { 'content-type': 'text/html; charset=utf-8' }).end(body);
}

function text(response: ServerResponse, status: number, body: string): void {
  response.writeHead(status, { 'content-type': 'text/plain; charset=utf-8' }).end(body);
}

function redirect(response: ServerResponse, location: string): void {
  // 303: the browser follows with a GET, so reloading never re-submits the purchase.
  response.writeHead(303, { location }).end();
}
