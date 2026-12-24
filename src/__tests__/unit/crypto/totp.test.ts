/**
 * RFC 6238 Appendix B test vectors (8 digits, 30 s step) and RFC 4648 base32.
 */
import { describe, it, expect } from 'vitest';
import { totp, verifyTotp, base32Decode } from '@/crypto/mac';

const sha1Key = new TextEncoder().encode('12345678901234567890');
const sha256Key = new TextEncoder().encode('12345678901234567890123456789012');

describe('TOTP', () => {
  it.each([
    [59, '94287082'], [1111111109, '07081804'], [1111111111, '14050471'],
    [1234567890, '89005924'], [2000000000, '69279037'], [20000000000, '65353130'],
  ])('SHA-1 at %i s', (seconds, expected) => {
    expect(totp(sha1Key, seconds * 1000, { digits: 8 })).toBe(expected);
  });

  it.each([[59, '46119246'], [1111111109, '68084774']])('SHA-256 at %i s', (seconds, expected) => {
    expect(totp(sha256Key, seconds * 1000, { digits: 8, algorithm: 'sha256' })).toBe(expected);
  });

  it('accepts the neighbouring step and refuses a code two steps away', () => {
    const at = 1111111109 * 1000;
    expect(verifyTotp(sha1Key, totp(sha1Key, at - 30_000), at)).toBe(true);
    expect(verifyTotp(sha1Key, totp(sha1Key, at - 60_000), at)).toBe(false);
  });

  it('decodes base32', () => {
    expect(new TextDecoder().decode(base32Decode('MZXW6YTBOI======'))).toBe('foobar');
  });
});
