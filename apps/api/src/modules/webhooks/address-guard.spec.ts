import { isPrivateAddress, looksPrivate } from './address-guard.js';

describe('isPrivateAddress', () => {
  it.each([
    '127.0.0.1',
    '127.255.255.254',
    '10.0.0.5',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.1.10',
    '169.254.169.254', // cloud metadata service
    '100.64.0.1',
    '0.0.0.0',
    '255.255.255.255',
    '::1',
    '::',
    'fc00::1',
    'fd12:3456::1',
    'fe80::1',
    '::ffff:127.0.0.1',
    '::ffff:10.0.0.1',
  ])('blocks %s', (address) => {
    expect(isPrivateAddress(address)).toBe(true);
  });

  it.each([
    '8.8.8.8',
    '1.1.1.1',
    '172.15.255.255',
    '172.32.0.1',
    '2606:4700:4700::1111',
    '::ffff:8.8.8.8',
  ])('allows the public address %s', (address) => {
    expect(isPrivateAddress(address)).toBe(false);
  });

  it('blocks anything that is not an IP address', () => {
    expect(isPrivateAddress('example.com')).toBe(true);
    expect(isPrivateAddress('')).toBe(true);
  });
});

describe('looksPrivate', () => {
  it.each([
    'http://localhost:3000/hook',
    'http://api.localhost/hook',
    'http://printer.local/hook',
    'http://db.internal/hook',
    'http://127.0.0.1/hook',
    'http://[::1]:8080/hook',
    'https://192.168.0.2/hook',
  ])('flags %s', (url) => {
    expect(looksPrivate(new URL(url))).toBe(true);
  });

  it.each(['https://example.com/hook', 'https://8.8.8.8/hook', 'https://shop.example.in/a?b=1'])(
    'accepts %s',
    (url) => {
      expect(looksPrivate(new URL(url))).toBe(false);
    },
  );
});
