import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG } from '../../config/config.module.js';
import type { AppConfig } from '../../config/env.js';

const ALGORITHM = 'aes-256-gcm';
const VERSION = 'v1';
const IV_BYTES = 12;

/**
 * Encrypts values that must be read back later (bank account numbers, webhook
 * signing secrets). Values that only need comparing are hashed instead.
 *
 * Output format: `v1.<iv>.<auth tag>.<ciphertext>`, each part base64url. The
 * version prefix leaves room to rotate the key or algorithm.
 */
@Injectable()
export class EncryptionService {
  private readonly key: Buffer;

  constructor(@Inject(APP_CONFIG) config: Pick<AppConfig, 'DATA_ENCRYPTION_KEY'>) {
    this.key = Buffer.from(config.DATA_ENCRYPTION_KEY, 'base64');
  }

  encrypt(plaintext: string): string {
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv(ALGORITHM, this.key, iv);
    const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    return [VERSION, ...[iv, cipher.getAuthTag(), ciphertext].map(encode)].join('.');
  }

  /** Throws if the value was tampered with or encrypted under a different key. */
  decrypt(encrypted: string): string {
    const [version, iv, authTag, ciphertext] = encrypted.split('.');
    if (version !== VERSION || !iv || !authTag || ciphertext === undefined) {
      throw new Error('Encrypted value has an unknown format');
    }
    const decipher = createDecipheriv(ALGORITHM, this.key, decode(iv));
    decipher.setAuthTag(decode(authTag));
    return Buffer.concat([decipher.update(decode(ciphertext)), decipher.final()]).toString('utf8');
  }
}

function encode(bytes: Buffer): string {
  return bytes.toString('base64url');
}

function decode(text: string): Buffer {
  return Buffer.from(text, 'base64url');
}
