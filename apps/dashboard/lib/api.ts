/** A failed request, carrying the message the API wrote for the person. */
export class ApiRequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly field?: string,
  ) {
    super(message);
    this.name = 'ApiRequestError';
  }
}

export interface Page<Item> {
  items: Item[];
  has_more: boolean;
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: object;
}

async function send<T>(url: string, options: RequestOptions): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: options.method ?? 'GET',
      headers: options.body ? { 'content-type': 'application/json' } : undefined,
      body: options.body ? JSON.stringify(options.body) : undefined,
      cache: 'no-store',
    });
  } catch {
    throw new ApiRequestError(0, 'Could not reach the server. Check your connection.');
  }

  if (response.status === 204) {
    return undefined as T;
  }
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiRequestError(
      response.status,
      payload?.error?.description ?? 'Something went wrong. Please try again.',
      payload?.error?.field,
    );
  }
  return payload as T;
}

/**
 * Calls the PayGate API as the signed-in merchant. `path` is the API path
 * without the version, e.g. `/payments?status=captured`.
 */
export async function api<T>(path: string, options: RequestOptions = {}): Promise<T> {
  try {
    return await send<T>(`/api/proxy${path}`, options);
  } catch (error) {
    if (error instanceof ApiRequestError && error.status === 401) {
      // The session ended. Nothing on this page can work until they sign in again.
      window.location.assign('/login');
    }
    throw error;
  }
}

export const session = {
  signIn: (intent: 'login' | 'signup', credentials: object) =>
    send<{ merchant: { name: string } }>('/api/session', {
      method: 'POST',
      body: { intent, ...credentials },
    }),
  signOut: () => send<void>('/api/session', { method: 'DELETE' }),
};
