import { cookies } from 'next/headers';
import type { NextRequest } from 'next/server';
import {
  callBackend,
  clientAddress,
  errorResponse,
  isSameOrigin,
  SESSION_COOKIE,
} from '@/lib/server/backend';

const FORBIDDEN = () =>
  errorResponse(403, 'FORBIDDEN_ERROR', 'Request did not come from the dashboard');

/** Who is signed in. */
export async function GET(request: NextRequest): Promise<Response> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) {
    return errorResponse(401, 'AUTHENTICATION_ERROR', 'Not signed in');
  }
  return callBackend('/auth/me', { token, forwardedFor: clientAddress(request) });
}

/** Sign in or sign up. On success the session token goes into an httpOnly cookie. */
export async function POST(request: NextRequest): Promise<Response> {
  if (!isSameOrigin(request)) {
    return FORBIDDEN();
  }
  const { intent, ...credentials } = (await request.json().catch(() => ({}))) as {
    intent?: string;
  };
  if (intent !== 'login' && intent !== 'signup') {
    return errorResponse(400, 'BAD_REQUEST_ERROR', 'intent must be "login" or "signup"');
  }

  const response = await callBackend(`/auth/${intent}`, {
    method: 'POST',
    body: credentials,
    forwardedFor: clientAddress(request),
  });
  const payload = await response.json();
  if (!response.ok) {
    return Response.json(payload, { status: response.status });
  }

  (await cookies()).set(SESSION_COOKIE, payload.session.token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    expires: new Date(payload.session.expires_at),
  });
  // The token itself is deliberately left out of what the browser's script sees.
  return Response.json({ merchant: payload.merchant });
}

/** Sign out: ends the session on the API as well as removing the cookie. */
export async function DELETE(request: NextRequest): Promise<Response> {
  if (!isSameOrigin(request)) {
    return FORBIDDEN();
  }
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) {
    await callBackend('/auth/logout', { method: 'POST', token });
  }
  jar.delete(SESSION_COOKIE);
  return new Response(null, { status: 204 });
}
