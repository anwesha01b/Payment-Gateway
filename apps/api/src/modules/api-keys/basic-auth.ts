export interface BasicCredentials {
  username: string;
  password: string;
}

const BASIC = /^Basic ([A-Za-z0-9+/]+={0,2})$/;

/** Parses an `Authorization: Basic ...` header. Returns null if it is absent or malformed. */
export function parseBasicAuth(header: string | undefined): BasicCredentials | null {
  const encoded = BASIC.exec(header ?? '')?.[1];
  if (!encoded) {
    return null;
  }
  const decoded = Buffer.from(encoded, 'base64').toString('utf8');
  const separator = decoded.indexOf(':');
  if (separator <= 0 || separator === decoded.length - 1) {
    return null;
  }
  return { username: decoded.slice(0, separator), password: decoded.slice(separator + 1) };
}
