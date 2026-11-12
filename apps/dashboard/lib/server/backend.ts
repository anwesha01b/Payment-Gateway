import 'server-only';
import type { NextRequest } from 'next/server';

/**
 * Server-side access to the PayGate API.
 *
 * The browser never talks to the API or sees the session token. It calls this
 * app's own `/api` routes, which hold the token in an httpOnly cookie and add
 * it here. A script injected into a dashboard page therefore cannot steal the
 * session, which it could if the token lived in browser storage.
 */

const API_URL = (process.env.API_URL ?? 'http://localhost:3000').replace(/\/$/, '');

export const SESSION_COOKIE = 'paygate_session';
/** Readable by the page's own JavaScript: it only says which mode is on screen. */
export const MODE_COOKIE = 'paygate_mode';

export type Mode = 'test' | 'live';

export function readMode(value: string | undefined): Mode {
  return value === 'live' ? 'live' : 'test';
}

export interface BackendRequest {
  method?: string;
  token?: string;
  mode?: Mode;
  /** Sent as-is: either JSON text from the browser or an object to serialise. */
  body?: string | object;
  idempotencyKey?: string | null;
  /** The browser's address, so the API rate-limits the person and not this server. */
  forwardedFor?: string | null;
}

export async function callBackend(path: string, request: BackendRequest = {}): Promise<Response> {
  const headers = new Headers();
  if (request.token) {
    headers.set('authorization', `Bearer ${request.token}`);
  }
  if (request.mode) {
    headers.set('x-paygate-mode', request.mode);
  }
  if (request.body !== undefined) {
    headers.set('content-type', 'application/json');
  }
  if (request.idempotencyKey) {
    headers.set('idempotency-key', request.idempotencyKey);
  }
  if (request.forwardedFor) {
    headers.set('x-forwarded-for', request.forwardedFor);
  }

  try {
    return await fetch(`${API_URL}/v1${path}`, {
      method: request.method ?? 'GET',
      headers,
      body: typeof request.body === 'object' ? JSON.stringify(request.body) : request.body,
      cache: 'no-store',
    });
  } catch {
    return errorResponse(502, 'SERVICE_UNAVAILABLE_ERROR', 'The payment service cannot be reached');
  }
}

/** An error in the same shape the API uses, so the browser handles one format. */
export function errorResponse(status: number, code: string, description: string): Response {
  return Response.json({ error: { code, description } }, { status });
}

/**
 * Guards against cross-site request forgery. The session is a cookie, which the
 * browser attaches to requests from any site, so a request that changes
 * something must prove it came from the dashboard's own pages.
 */
export function isSameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get('origin');
  const host = request.headers.get('host');
  return origin !== null && host !== null && URL.canParse(origin) && new URL(origin).host === host;
}

export function clientAddress(request: NextRequest): string | null {
  return request.headers.get('x-forwarded-for');
}
