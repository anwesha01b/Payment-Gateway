import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { ForbiddenAddressError, WebhookHttpClient } from './webhook-http-client.js';

describe('WebhookHttpClient', () => {
  let server: http.Server;
  let port: number;
  let received: Array<{ body: string; headers: http.IncomingHttpHeaders }>;

  beforeAll(async () => {
    server = http.createServer((request, response) => {
      let body = '';
      request.on('data', (chunk) => (body += chunk));
      request.on('end', () => {
        received.push({ body, headers: request.headers });
        if (request.url === '/redirect') {
          response.writeHead(302, { location: '/elsewhere' }).end();
        } else {
          response.writeHead(request.url === '/fail' ? 500 : 204).end();
        }
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = (server.address() as AddressInfo).port;
  });

  beforeEach(() => {
    received = [];
  });

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  describe('when private addresses are allowed (local development)', () => {
    const client = new WebhookHttpClient({ WEBHOOK_ALLOW_PRIVATE_ADDRESSES: true });

    it('posts the body and headers and reports the status', async () => {
      const response = await client.post(`http://127.0.0.1:${port}/ok`, '{"a":"₹"}', {
        'content-type': 'application/json',
        'x-test': 'yes',
      });
      expect(response).toEqual({ status: 204 });
      expect(received[0]?.body).toBe('{"a":"₹"}');
      // Length is counted in bytes: the rupee sign takes three.
      expect(received[0]?.headers).toMatchObject({ 'x-test': 'yes', 'content-length': '11' });
    });

    it('reports an error status without throwing', async () => {
      expect(await client.post(`http://127.0.0.1:${port}/fail`, '{}', {})).toEqual({ status: 500 });
    });

    it('does not follow redirects', async () => {
      expect(await client.post(`http://127.0.0.1:${port}/redirect`, '{}', {})).toEqual({
        status: 302,
      });
      expect(received).toHaveLength(1);
    });

    it('rejects when nothing is listening', async () => {
      await expect(client.post('http://127.0.0.1:1/hook', '{}', {})).rejects.toThrow();
    });
  });

  describe('when private addresses are forbidden (production)', () => {
    const client = new WebhookHttpClient({ WEBHOOK_ALLOW_PRIVATE_ADDRESSES: false });

    it.each([
      ['a loopback IP', () => `http://127.0.0.1:${port}/ok`],
      ['an IPv6 loopback IP', () => `http://[::1]:${port}/ok`],
      ['a hostname that resolves to loopback', () => `http://localhost:${port}/ok`],
      ['the cloud metadata address', () => 'http://169.254.169.254/latest/meta-data'],
    ])('refuses %s and sends nothing', async (_name, url) => {
      await expect(client.post(url(), '{}', {})).rejects.toBeInstanceOf(ForbiddenAddressError);
      expect(received).toHaveLength(0);
    });
  });
});
