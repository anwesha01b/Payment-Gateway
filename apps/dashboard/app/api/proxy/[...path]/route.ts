import { cookies } from 'next/headers';
import type { NextRequest } from 'next/server';
import {
  callBackend,
  clientAddress,
  errorResponse,
  isSameOrigin,
  MODE_COOKIE,
  readMode,
  SESSION_COOKIE,
} from '@/lib/server/backend';

type Context = { params: Promise<{ path: string[] }> };

/**
 * Forwards a dashboard request to the PayGate API as the signed-in merchant,
 * in the mode the dashboard is showing.
 */
async function forward(request: NextRequest, context: Context): Promise<Response> {
  const isRead = request.method === 'GET';
  if (!isRead && !isSameOrigin(request)) {
    return errorResponse(403, 'FORBIDDEN_ERROR', 'Request did not come from the dashboard');
  }

  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) {
    return errorResponse(401, 'AUTHENTICATION_ERROR', 'Not signed in');
  }

  const { path } = await context.params;
  // Signing in and out go through /api/session, which manages the cookie.
  if (path[0] === 'auth') {
    return errorResponse(404, 'NOT_FOUND_ERROR', 'Not found');
  }

  const response = await callBackend(
    `/${path.map(encodeURIComponent).join('/')}${request.nextUrl.search}`,
    {
      method: request.method,
      token,
      mode: readMode(jar.get(MODE_COOKIE)?.value),
      body: isRead ? undefined : await request.text(),
      idempotencyKey: request.headers.get('idempotency-key'),
      forwardedFor: clientAddress(request),
    },
  );

  if (response.status === 401) {
    // The session expired or was revoked; a stale cookie would only cause confusion.
    jar.delete(SESSION_COOKIE);
  }
  return new Response(response.status === 204 ? null : await response.text(), {
    status: response.status,
    headers: { 'content-type': 'application/json' },
  });
}

export { forward as GET, forward as POST, forward as PATCH, forward as DELETE };
