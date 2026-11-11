import http from 'node:http';
import type { AddressInfo } from 'node:net';

export interface ReceivedWebhook {
  headers: http.IncomingHttpHeaders;
  /** The exact bytes received: what a signature must be checked against. */
  rawBody: string;
  body: { id: string; type: string; mode: string; created_at: string; data: { id: string } };
}

/** A stand-in for a merchant's server: records every webhook it is sent. */
export class WebhookReceiver {
  readonly received: ReceivedWebhook[] = [];
  /** What the receiver answers with. Change it to simulate a broken merchant server. */
  respondWith = 200;

  private constructor(
    private readonly server: http.Server,
    readonly url: string,
  ) {}

  static async start(): Promise<WebhookReceiver> {
    const server = http.createServer();
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    const receiver = new WebhookReceiver(server, `http://127.0.0.1:${port}/webhooks`);

    server.on('request', (request, response) => {
      let rawBody = '';
      request.on('data', (chunk) => (rawBody += chunk));
      request.on('end', () => {
        receiver.received.push({ headers: request.headers, rawBody, body: JSON.parse(rawBody) });
        response.writeHead(receiver.respondWith).end();
      });
    });
    return receiver;
  }

  types(): string[] {
    return this.received.map((webhook) => webhook.body.type);
  }

  reset(): void {
    this.received.length = 0;
    this.respondWith = 200;
  }

  stop(): Promise<void> {
    return new Promise((resolve) => this.server.close(() => resolve()));
  }
}
