/**
 * RIPEMD-160, Whirlpool, Tiger, HAVAL-256 (3 passes), GOST R 34.11-94 and the most-significant-bit-first CRC-32,
 * checked against the vectors shipped with mhash 0.9.9.9 (src/hash_test.sh), the library AIDE links on Ubuntu.
 */
import { describe, expect, it } from 'vitest';
import { bytesToHex, utf8ToBytes } from '@/crypto/encoding';
import { crc32MostSignificantFirst, gostHash94, haval256, ripemd160, tiger, whirlpool } from '@/crypto/hash';

const ALPHABET = 'abcdefghijklmnopqrstuvwxyz';
const ALPHANUMERIC = `ABCDEFGHIJKLMNOPQRSTUVWXYZ${ALPHABET}0123456789`;
const TIGER_TITLE = 'Tiger - A Fast New Hash Function, by Ross Anderson and Eli Biham';

const VECTORS: ReadonlyArray<readonly [string, (input: Uint8Array) => Uint8Array, string, string]> = [
  ['ripemd160', ripemd160, '', '9c1185a5c5e9fc54612808977ee8f548b2258d31'],
  ['ripemd160', ripemd160, 'abc', '8eb208f7e05d987a9b044a8e98c6b087f15a0bfc'],
  ['ripemd160', ripemd160, ALPHANUMERIC, 'b0e20b6e3116640286ed3a87a5713079b21f5189'],
  ['ripemd160', ripemd160, 'a'.repeat(1000000), '52783243c1697bdbe16d37f97f68f08325dc1528'],
  ['whirlpool', whirlpool, '', '19fa61d75522a4669b44e39c1d2e1726c530232130d407f89afee0964997f7a73e83be698b288febcf88e3e03c4f0757ea8964e59b63d93708b138cc42a66eb3'],
  ['whirlpool', whirlpool, 'abc', '4e2448a4c6f486bb16b6562c73b4020bf3043e3a731bce721ae1b303d97e6d4c7181eebdb6c57e277d0e34957114cbd6c797fc9d95d8b582d225292076d4eef5'],
  ['whirlpool', whirlpool, ALPHANUMERIC, 'dc37e008cf9ee69bf11f00ed9aba26901dd7c28cdec066cc6af42e40f82f3a1e08eba26629129d8fb7cb57211b9281a65517cc879d7b962142c65f5a7af01467'],
  ['tiger', tiger, '', '24f0130c63ac933216166e76b1bb925ff373de2d49584e7a'],
  ['tiger', tiger, 'abc', 'f258c1e88414ab2a527ab541ffc5b8bf935f7b951c132951'],
  ['tiger', tiger, TIGER_TITLE, '0c410a042968868a1671da5a3fd29a725ec1e457d3cdb303'],
  ['tiger', tiger, `${ALPHANUMERIC}+-${ALPHANUMERIC}+-`, '00b83eb4e53440c576ac6aaee0a7485825fd15e70a59ffe4'],
  ['haval256', haval256, ALPHABET, '72fad4bde1da8c8332fb60561a780e7f504f21547b98686824fc33fc796afa76'],
  ['haval256', haval256, ALPHANUMERIC, '899397d96489281e9e76d5e65abab751f312e06c06c07c9c1d42abd31bb6a404'],
  ['gost', gostHash94, 'This is message, length=32 bytes', 'b1c466d37519b82e8319819ff32595e047a28cb6f83eff1c6916a815a637fffa'],
  ['gost', gostHash94, 'Suppose the original message has length = 50 bytes', '471aba57a60a770d3a76130635c1fbea4ef14de51f78b4ae57dd893b62f55208'],
];

describe('the digests mhash provides', () => {
  it.each(VECTORS)('%s of a published message', (_name, digest, message, expected) => {
    expect(bytesToHex(digest(utf8ToBytes(message)))).toBe(expected);
  });

  it('crc32 with the most significant bit first', () => {
    const complement = ~crc32MostSignificantFirst(utf8ToBytes('checksum'), 0xffffffff) >>> 0;
    expect(complement.toString(16)).toBe('2eb0be7f');
  });
});
