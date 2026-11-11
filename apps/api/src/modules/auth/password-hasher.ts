import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { Injectable } from '@nestjs/common';

interface ScryptParams {
  /** CPU/memory cost as a power of two. */
  logN: number;
  r: number;
  p: number;
}

// OWASP password-storage recommendation for scrypt (N=2^15, r=8, p=3).
const CURRENT_PARAMS: ScryptParams = { logN: 15, r: 8, p: 3 };
const SALT_BYTES = 16;
const KEY_BYTES = 32;
const SCHEME = 'scrypt';

/**
 * Hashes passwords with scrypt. The parameters and salt are stored inside the
 * hash string (`scrypt$logN$r$p$salt$key`), so they can be raised later without
 * invalidating existing passwords.
 */
@Injectable()
export class PasswordHasher {
  async hash(password: string): Promise<string> {
    const salt = randomBytes(SALT_BYTES);
    const key = await derive(password, salt, CURRENT_PARAMS, KEY_BYTES);
    const { logN, r, p } = CURRENT_PARAMS;
    return [SCHEME, logN, r, p, salt.toString('base64'), key.toString('base64')].join('$');
  }

  /** Returns false for a wrong password and for a stored hash it cannot parse. */
  async verify(password: string, storedHash: string): Promise<boolean> {
    const [scheme, logN, r, p, salt, key] = storedHash.split('$');
    if (scheme !== SCHEME || !logN || !r || !p || !salt || !key) {
      return false;
    }
    const params = { logN: Number(logN), r: Number(r), p: Number(p) };
    if (!Object.values(params).every((value) => Number.isInteger(value) && value > 0)) {
      return false;
    }
    const expected = Buffer.from(key, 'base64');
    try {
      const actual = await derive(password, Buffer.from(salt, 'base64'), params, expected.length);
      return timingSafeEqual(actual, expected);
    } catch {
      return false;
    }
  }
}

function derive(
  password: string,
  salt: Buffer,
  { logN, r, p }: ScryptParams,
  keyLength: number,
): Promise<Buffer> {
  const N = 2 ** logN;
  // scrypt needs about 128 * N * r bytes; Node's default cap is just below that.
  const maxmem = 256 * N * r;
  return new Promise((resolve, reject) => {
    scrypt(password.normalize('NFKC'), salt, keyLength, { N, r, p, maxmem }, (error, key) => {
      if (error) {
        reject(error);
      } else {
        resolve(key);
      }
    });
  });
}
