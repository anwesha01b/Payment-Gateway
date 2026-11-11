import { PasswordHasher } from './password-hasher.js';

describe('PasswordHasher', () => {
  const hasher = new PasswordHasher();

  it('verifies the password it hashed', async () => {
    const hash = await hasher.hash('correct horse battery');
    expect(await hasher.verify('correct horse battery', hash)).toBe(true);
  });

  it('rejects a different password', async () => {
    const hash = await hasher.hash('correct horse battery');
    expect(await hasher.verify('correct horse batterz', hash)).toBe(false);
  });

  it('salts: the same password hashes differently each time', async () => {
    const [first, second] = await Promise.all([hasher.hash('same'), hasher.hash('same')]);
    expect(first).not.toBe(second);
  });

  it('records the algorithm and its parameters in the hash', async () => {
    expect(await hasher.hash('anything')).toMatch(/^scrypt\$15\$8\$3\$[^$]+\$[^$]+$/);
  });

  it('still verifies a hash made with older, weaker parameters', async () => {
    // scrypt, N=2^10, r=8, p=1, salt "0123456789abcdef", password "legacy".
    const { scryptSync } = await import('node:crypto');
    const salt = Buffer.from('0123456789abcdef');
    const key = scryptSync('legacy', salt, 32, { N: 1024, r: 8, p: 1 });
    const stored = `scrypt$10$8$1$${salt.toString('base64')}$${key.toString('base64')}`;

    expect(await hasher.verify('legacy', stored)).toBe(true);
    expect(await hasher.verify('wrong', stored)).toBe(false);
  });

  it.each(['', 'plaintext', 'bcrypt$10$abc', 'scrypt$x$8$3$c2FsdA==$a2V5', 'scrypt$15$8$3$$'])(
    'returns false for the unusable stored hash %j',
    async (stored) => {
      expect(await hasher.verify('anything', stored)).toBe(false);
    },
  );
});
