/*
 * Probe — base64 is read and written by the browser when it knows how (Uint8Array.fromBase64 / toBase64, ECMAScript 2026), by our own code otherwise.
 *
 * Measured on e420b5d4c in Chromium: opening the closing lab of the Linux book spends 40 ms in the character loop of base64ToBytes; the native call answers
 * in under 2 ms. Node 22 has no native call, so the browser is played by the two methods defined below, written with Buffer.
 *
 * On e420b5d4c the two cases that count the native calls fall. The others pass on both sides: they are the contract the native path must not change
 * (what is refused stays refused with the same message, unpadded text is still read).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { base64ToBytes, bytesToBase64 } from '@/crypto/encoding';

interface NativeBase64 { fromBase64?: (text: string) => Uint8Array }

const reader = Uint8Array as unknown as NativeBase64;
const writer = Uint8Array.prototype as unknown as { toBase64?: () => string };

const sampleOf = (length: number): Uint8Array => Uint8Array.from({ length }, (_, at) => (at * 73 + (at >> 3)) & 0xff);
const LENGTHS = [0, 1, 2, 3, 4, 63, 64, 65, 3071, 3072, 3073, 10_000];

const answerOf = (text: string): string => {
  try {
    return [...base64ToBytes(text)].join(',');
  } catch (error) {
    return `refused: ${(error as Error).message}`;
  }
};

describe('base64 without a native call', () => {
  it('reads back what it writes, and what Buffer writes', () => {
    for (const length of LENGTHS) {
      const bytes = sampleOf(length);
      expect(bytesToBase64(bytes)).toBe(Buffer.from(bytes).toString('base64'));
      expect([...base64ToBytes(Buffer.from(bytes).toString('base64'))]).toEqual([...bytes]);
    }
  });
});

describe('base64 with the native calls of the browser', () => {
  const texts = ['', 'QQ==', 'QQ', 'QUI=', 'QUJD', 'QR==', 'Q', 'QUJ*', 'QU JD', 'QUJD\n', '====', 'QUJD====', 'QUJDé'];
  let withoutNative: string[];
  let reads = 0;
  let writes = 0;

  beforeEach(() => {
    withoutNative = texts.map(answerOf);
    reads = 0;
    writes = 0;
    reader.fromBase64 = (text) => {
      reads++;
      const packed = text.replace(/[\t\n\f\r ]/g, '');
      if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}(?:==)?|[A-Za-z0-9+/]{3}=?)?$/.test(packed)) throw new SyntaxError('Found a character that cannot be part of a valid base64 string.');
      return new Uint8Array(Buffer.from(packed, 'base64'));
    };
    writer.toBase64 = function toBase64(this: Uint8Array) {
      writes++;
      return Buffer.from(this).toString('base64');
    };
  });

  afterEach(() => {
    delete reader.fromBase64;
    delete writer.toBase64;
  });

  it('hands the text to the browser', () => {
    const text = Buffer.from(sampleOf(5_000)).toString('base64');
    expect([...base64ToBytes(text)]).toEqual([...sampleOf(5_000)]);
    expect(reads).toBe(1);
  });

  it('lets the browser write', () => {
    expect(bytesToBase64(sampleOf(5_000))).toBe(Buffer.from(sampleOf(5_000)).toString('base64'));
    expect(writes).toBe(1);
  });

  it('answers what it answered without the browser, refusals included', () => {
    expect(texts.map(answerOf)).toEqual(withoutNative);
    expect(withoutNative.some((answer) => answer.startsWith('refused'))).toBe(true);
  });
});
