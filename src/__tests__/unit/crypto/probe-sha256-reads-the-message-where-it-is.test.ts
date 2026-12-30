/**
 * SHA-256 reads the message block by block where it lies, on signed 32-bit
 * integers, instead of copying it whole and going through doubles.
 *
 * Measured at the first Import of the lab 25-siege-tp of the FortiGate book:
 * the first SNMPv3 trap derives two keys, that is two digests of 1 MiB (RFC
 * 3414 section 2.6 repeats the passphrase over 1 048 576 bytes), and cost about
 * 5 % of the opening. One digest of 1 MiB, in Node: 58 ms then 29 to 38 ms
 * before, 22 ms then 11 to 14 ms after.
 *
 * Discriminated against 67019a8a9: 1 case of 5 falls there (the copy of the
 * message). A duration is not asserted, it would depend on the machine. Pass
 * either way, as non-regression against node:crypto: every length around the
 * padding, 1 MiB, SHA-224, and the SNMPv3 keys for passphrases that do and do
 * not divide the block.
 */
import { describe, it, expect, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { sha224, sha256 } from '@/crypto/hash/sha256';
import { passphraseToKey } from '@/network/snmp/v3/UsmKeys';

const MEBIBYTE = 1_048_576;
const message = (length: number): Uint8Array => Uint8Array.from({ length }, (_, index) => (index * 197 + (index >> 8)) & 0xff);
const reference = (name: string, input: Uint8Array): string => createHash(name).update(input).digest('hex');
const hex = (digest: Uint8Array): string => Buffer.from(digest).toString('hex');

describe('sha256', () => {
  it('copies no more than the last block of the message', () => {
    const input = message(MEBIBYTE + 5);
    const copied: number[] = [];
    const set = Uint8Array.prototype.set;
    const spy = vi.spyOn(Uint8Array.prototype, 'set').mockImplementation(function (this: Uint8Array, source, offset) {
      copied.push(source.length);
      return set.call(this, source, offset);
    });
    const digest = sha256(input);
    spy.mockRestore();
    expect(hex(digest)).toBe(reference('sha256', input));
    expect(copied).toEqual([5]);
  });

  it('agrees with node:crypto on every length up to three blocks', () => {
    for (let length = 0; length <= 192; length++) {
      const input = message(length);
      expect(hex(sha256(input)), `length ${length}`).toBe(reference('sha256', input));
    }
  });

  it('agrees with node:crypto on 1 MiB, and leaves the message as it was', () => {
    const input = message(MEBIBYTE);
    expect(hex(sha256(input))).toBe(reference('sha256', input));
    expect(Buffer.compare(input, message(MEBIBYTE))).toBe(0);
  });

  it('agrees with node:crypto for SHA-224', () => {
    for (const length of [0, 3, 55, 56, 64, 1000]) {
      expect(hex(sha224(message(length))), `length ${length}`).toBe(reference('sha224', message(length)));
    }
  });
});

describe('the key of an SNMPv3 passphrase', () => {
  it('is the digest of the passphrase repeated over 1 MiB', () => {
    for (const passphrase of ['maplesyrup', 'Fortinet', 'motdepasse12', 'x'.repeat(64), 'y'.repeat(99)]) {
      const repeated = Buffer.alloc(MEBIBYTE, passphrase);
      expect(hex(passphraseToKey('sha256', passphrase)), passphrase).toBe(reference('sha256', repeated));
      expect(hex(passphraseToKey('sha1', passphrase)), passphrase).toBe(reference('sha1', repeated));
    }
  });
});
