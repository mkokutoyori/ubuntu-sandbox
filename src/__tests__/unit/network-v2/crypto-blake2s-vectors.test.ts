/**
 * BLAKE2s (RFC 7693) and HMAC-BLAKE2s as WireGuard uses them (wireguard-linux-compat src/crypto/zinc/selftest/blake2s.c, tag at
 * clone time: master). The inputs are buf[i] = i and key[i] = i, hashed over the first N bytes; the expected digests are the
 * vectors of that self-test, checked against Python's hashlib.blake2s. HMAC digests come from Python's hmac module (block size 64).
 *
 * Measured on the base: the module did not exist, every case falls.
 */
import { describe, it, expect } from 'vitest';
import { blake2s, hmacBlake2s } from '@/crypto/hash/blake2s';

const UNKEYED: Readonly<Record<number, string>> = {
  0: '69217a3079908094e11121d042354a7c1f55b6482ca1a51e1b250dfd1ed0eef9',
  1: 'e34d74dbaf4ff4c6abd871cc220451d2ea2648846c7757fbaac82fe51ad64bea',
  63: 'e57cb79487dd57902432b250733813bd96a84efce59f650fac26e6696aefafc3',
  64: '56f34e8b96557e90c1f24b52d0c89d51086acf1b00f634cf1dde9233b8eaaa3e',
  65: '1b53ee94aaf34e4b159d48de352c7f0661d0a40edff95a0b1639b4090e974472',
  255: 'f03f5789d3336b80d002d59fdf918bdb775b00956ed5528e86aa994acb38fe2d',
};
const KEYED: Readonly<Record<number, string>> = {
  0: '48a8997da407876b3d79c0d92325ad3b89cbb754d86ab71aee047ad345fd2c49',
  1: '40d15fee7c328830166ac3f918650f807e7e01e177258cdc0a39b11f598066f1',
  64: '8975b0577fd35566d750b362b0897a26c399136df07bababbde6203ff2954ed4',
  129: '46a73a8dd3e70f59d3942c01df599def783c9da82fd83222cd662b53dce7dbdf',
};
const HMAC_KEY32 = 'ed12759c50da70dce10657723a90dd2501c2aaea2b742d267defd357c243696f';
const HMAC_KEY100 = 'd45eb0483661cbe8548ef1f9a5ef501926cab94380d5582075970e303c1427af';

const hex = (bytes: Uint8Array): string => [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
const BUFFER = Uint8Array.from({ length: 256 }, (_, index) => index);
const KEY = Uint8Array.from({ length: 32 }, (_, index) => index);

describe('BLAKE2s', () => {
  for (const [length, expected] of Object.entries(UNKEYED)) {
    it(`unkeyed over ${length} bytes`, () => {
      expect(hex(blake2s(BUFFER.subarray(0, Number(length))))).toBe(expected);
    });
  }
  for (const [length, expected] of Object.entries(KEYED)) {
    it(`keyed over ${length} bytes`, () => {
      expect(hex(blake2s(BUFFER.subarray(0, Number(length)), 32, KEY))).toBe(expected);
    });
  }
  it('abc matches RFC 7693 appendix B', () => {
    expect(hex(blake2s(new TextEncoder().encode('abc')))).toBe('508c5e8c327c14e2e1a72ba34eeb452f37458b209ed63a294d999b4c86675982');
  });
  it('HMAC with a key shorter than the block', () => {
    expect(hex(hmacBlake2s(KEY, new TextEncoder().encode('wireguard hmac')))).toBe(HMAC_KEY32);
  });
  it('HMAC with a key longer than the block is hashed first', () => {
    expect(hex(hmacBlake2s(Uint8Array.from({ length: 100 }, (_, index) => index), new TextEncoder().encode('wireguard hmac')))).toBe(HMAC_KEY100);
  });
});
