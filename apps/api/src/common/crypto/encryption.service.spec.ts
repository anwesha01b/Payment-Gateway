import { EncryptionService } from './encryption.service.js';

const keyOf = (byte: number) => ({
  DATA_ENCRYPTION_KEY: Buffer.alloc(32, byte).toString('base64'),
});

describe('EncryptionService', () => {
  const service = new EncryptionService(keyOf(1));

  it('decrypts what it encrypted', () => {
    expect(service.decrypt(service.encrypt('50100123456789'))).toBe('50100123456789');
    expect(service.decrypt(service.encrypt(''))).toBe('');
  });

  it('does not contain the plaintext and differs on every call', () => {
    const first = service.encrypt('50100123456789');
    const second = service.encrypt('50100123456789');
    expect(first).toMatch(/^v1\./);
    expect(first).not.toContain('50100123456789');
    expect(first).not.toBe(second);
  });

  it('refuses a value that was modified', () => {
    const parts = service.encrypt('50100123456789').split('.');
    const ciphertext = Buffer.from(parts[3]!, 'base64url');
    ciphertext[0]! ^= 1;
    parts[3] = ciphertext.toString('base64url');
    expect(() => service.decrypt(parts.join('.'))).toThrow();
  });

  it('refuses a value encrypted with another key', () => {
    const other = new EncryptionService(keyOf(2));
    expect(() => other.decrypt(service.encrypt('50100123456789'))).toThrow();
  });

  it.each(['', 'plaintext', 'v2.a.b.c', 'v1.only-two'])('refuses the malformed value %j', (v) => {
    expect(() => service.decrypt(v)).toThrow();
  });
});
