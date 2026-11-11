import { lookup as dnsLookup } from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import { isIP, type LookupFunction } from 'node:net';
import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG } from '../../config/config.module.js';
import type { AppConfig } from '../../config/env.js';
import { hostOf, isPrivateAddress } from './address-guard.js';

export interface WebhookResponse {
  status: number;
}

export class ForbiddenAddressError extends Error {
  constructor(host: string) {
    super(`Webhook host ${host} resolves to a private or reserved address`);
    this.name = 'ForbiddenAddressError';
  }
}

const TIMEOUT_MS = 10_000;

/**
 * Sends a webhook to a URL chosen by a merchant, which makes it untrusted input.
 * Protections: private addresses are refused, redirects are not followed, and
 * the whole request has a hard time limit.
 */
@Injectable()
export class WebhookHttpClient {
  private readonly allowPrivate: boolean;

  constructor(@Inject(APP_CONFIG) config: Pick<AppConfig, 'WEBHOOK_ALLOW_PRIVATE_ADDRESSES'>) {
    this.allowPrivate = config.WEBHOOK_ALLOW_PRIVATE_ADDRESSES;
  }

  post(url: string, body: string, headers: Record<string, string>): Promise<WebhookResponse> {
    const target = new URL(url);
    const host = hostOf(target);
    // A literal IP address is never looked up, so it has to be checked here.
    if (!this.allowPrivate && isIP(host) !== 0 && isPrivateAddress(host)) {
      return Promise.reject(new ForbiddenAddressError(host));
    }

    const transport = target.protocol === 'https:' ? https : http;
    return new Promise((resolve, reject) => {
      const request = transport.request(
        target,
        {
          method: 'POST',
          headers: { ...headers, 'content-length': Buffer.byteLength(body) },
          signal: AbortSignal.timeout(TIMEOUT_MS),
          // Checked at the moment of connecting, not earlier: a hostname that was
          // public when the endpoint was saved may point somewhere private now.
          lookup: this.allowPrivate ? undefined : guardedLookup,
        },
        (response) => {
          // The body is not needed; discard it so the connection can close.
          response.resume();
          response.on('end', () => resolve({ status: response.statusCode ?? 0 }));
          response.on('error', reject);
        },
      );
      request.on('error', reject);
      request.end(body);
    });
  }
}

/** DNS lookup that fails if the name resolves to any private address. */
const guardedLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, options, (error, address, family) => {
    if (error) {
      callback(error, address, family);
      return;
    }
    const addresses = Array.isArray(address) ? address.map((entry) => entry.address) : [address];
    if (addresses.some(isPrivateAddress)) {
      callback(new ForbiddenAddressError(hostname), address, family);
      return;
    }
    callback(null, address, family);
  });
};
