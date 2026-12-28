/*
 * Probe — the text of a file and its bytes, converted by the TextDecoder and the TextEncoder of the browser when the content is well formed.
 *
 * Measured on 6eeddfc29 (node): 38 ms to turn 5 MB of plain text into a string and 16 ms back, character by character; 3 ms and 3 ms now. The opening of the
 * closing lab of part 4 of the Syslog book converts the logs of its eight machines and falls from 1.9 to 1.5 s with the journals kept as bytes.
 *
 * Every case passes on both sides: it is a non-regression. The short contents still go through the hand-written loop, so that the same sequence, alone and
 * after a long prefix, compares the two ways: a byte that is not UTF-8 keeps its escape, a byte order mark stays, a lone surrogate becomes U+FFFD.
 */
import { describe, expect, it } from 'vitest';
import { bytesToFileText, fileTextByteLength, fileTextToBytes } from '@/crypto/encoding';

const PREFIX = 'journal de la machine '.repeat(20);
const SEQUENCES: Record<string, readonly number[]> = {
  'plain text': [0x61, 0x00, 0x7f],
  'two, three and four bytes': [0xc3, 0xa9, 0xe2, 0x82, 0xac, 0xf0, 0x9f, 0x98, 0x80],
  'a byte order mark': [0xef, 0xbb, 0xbf, 0x61],
  'an overlong form': [0xc0, 0x80, 0xe0, 0x80, 0xaf],
  'a surrogate': [0xed, 0xa0, 0x80, 0xed, 0xb0, 0x80],
  'beyond U+10FFFF': [0xf4, 0x90, 0x80, 0x80, 0xf5],
  'a truncated sequence': [0xe2, 0x82],
  'bytes of a program': [0x7f, 0x45, 0x4c, 0x46, 0xff, 0xfe, 0x80, 0x00, 0x01],
};

describe('file text decoded by the browser', () => {
  it.each(Object.entries(SEQUENCES))('%s reads the same alone and in a long file, and comes back', (_, sequence) => {
    const short = Uint8Array.from(sequence);
    const long = Uint8Array.from([...new TextEncoder().encode(PREFIX), ...sequence]);
    expect(bytesToFileText(long)).toBe(PREFIX + bytesToFileText(short));
    expect(fileTextToBytes(bytesToFileText(long))).toEqual(long);
    expect(fileTextByteLength(bytesToFileText(long))).toBe(long.length);
  });

  it('writes the same bytes for a text, short or long', () => {
    for (const text of ['é€😀', '\ud800', '\ud800x', '\udc41', 'x\udc80\ud83d\ude00\udcff']) {
      const bytes = [...fileTextToBytes(text)];
      expect([...fileTextToBytes(PREFIX + text)].slice(PREFIX.length)).toEqual(bytes);
    }
    expect([...fileTextToBytes('\ud800x')]).toEqual([0xef, 0xbf, 0xbd, 0x78]);
    expect([...fileTextToBytes('x\udc80')]).toEqual([0x78, 0x80]);
  });
});
