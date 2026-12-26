import type { HashAlgorithm } from './HashAlgorithm';
import { loadLittleEndianWords, padWithBitLength, storeLittleEndianWords } from './littleEndianWords';

const BLOCK_SIZE = 64;

const LEFT_WORDS = [
  0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 7, 4, 13, 1, 10, 6, 15, 3, 12, 0, 9, 5, 2, 14, 11, 8,
  3, 10, 14, 4, 9, 15, 8, 1, 2, 7, 0, 6, 13, 11, 5, 12, 1, 9, 11, 10, 0, 8, 12, 4, 13, 3, 7, 15, 14, 5, 6, 2,
  4, 0, 5, 9, 7, 12, 2, 10, 14, 1, 3, 8, 11, 6, 15, 13,
];
const RIGHT_WORDS = [
  5, 14, 7, 0, 9, 2, 11, 4, 13, 6, 15, 8, 1, 10, 3, 12, 6, 11, 3, 7, 0, 13, 5, 10, 14, 15, 8, 12, 4, 9, 1, 2,
  15, 5, 1, 3, 7, 14, 6, 9, 11, 8, 12, 2, 10, 0, 4, 13, 8, 6, 4, 1, 3, 11, 15, 0, 5, 12, 2, 13, 9, 7, 10, 14,
  12, 15, 10, 4, 1, 5, 8, 7, 6, 2, 13, 14, 0, 3, 9, 11,
];
const LEFT_SHIFTS = [
  11, 14, 15, 12, 5, 8, 7, 9, 11, 13, 14, 15, 6, 7, 9, 8, 7, 6, 8, 13, 11, 9, 7, 15, 7, 12, 15, 9, 11, 7, 13, 12,
  11, 13, 6, 7, 14, 9, 13, 15, 14, 8, 13, 6, 5, 12, 7, 5, 11, 12, 14, 15, 14, 15, 9, 8, 9, 14, 5, 6, 8, 6, 5, 12,
  9, 15, 5, 11, 6, 8, 13, 12, 5, 12, 13, 14, 11, 8, 5, 6,
];
const RIGHT_SHIFTS = [
  8, 9, 9, 11, 13, 15, 15, 5, 7, 7, 8, 11, 14, 14, 12, 6, 9, 13, 15, 7, 12, 8, 9, 11, 7, 7, 12, 7, 6, 15, 13, 11,
  9, 7, 15, 11, 8, 6, 6, 14, 12, 13, 5, 14, 13, 13, 7, 5, 15, 5, 8, 11, 14, 14, 6, 14, 6, 9, 12, 9, 12, 5, 15, 8,
  8, 5, 12, 9, 12, 5, 14, 6, 8, 13, 6, 5, 15, 13, 11, 11,
];
const LEFT_CONSTANTS = [0x00000000, 0x5a827999, 0x6ed9eba1, 0x8f1bbcdc, 0xa953fd4e];
const RIGHT_CONSTANTS = [0x50a28be6, 0x5c4dd124, 0x6d703ef3, 0x7a6d76e9, 0x00000000];

const rotateLeft = (value: number, count: number): number => (value << count) | (value >>> (32 - count));

function mix(selector: number, x: number, y: number, z: number): number {
  if (selector === 0) return x ^ y ^ z;
  if (selector === 1) return (x & y) | (~x & z);
  if (selector === 2) return (x | ~y) ^ z;
  if (selector === 3) return (x & z) | (y & ~z);
  return x ^ (y | ~z);
}

function runLine(state: Int32Array, block: Int32Array, words: readonly number[], shifts: readonly number[], constants: readonly number[], selectorOf: (round: number) => number): number[] {
  let [a, b, c, d, e] = state;
  for (let step = 0; step < 80; step++) {
    const round = step >> 4;
    const sum = (a + mix(selectorOf(round), b, c, d) + block[words[step]] + constants[round]) | 0;
    const next = (rotateLeft(sum, shifts[step]) + e) | 0;
    a = e;
    e = d;
    d = rotateLeft(c, 10);
    c = b;
    b = next;
  }
  return [a, b, c, d, e];
}

export function ripemd160(input: Uint8Array): Uint8Array {
  const state = Int32Array.of(0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0);
  const padded = padWithBitLength(input, BLOCK_SIZE, 0x80, 56);
  const block = new Int32Array(16);
  for (let offset = 0; offset < padded.length; offset += BLOCK_SIZE) {
    loadLittleEndianWords(block, padded, offset);
    const left = runLine(state, block, LEFT_WORDS, LEFT_SHIFTS, LEFT_CONSTANTS, (round) => round);
    const right = runLine(state, block, RIGHT_WORDS, RIGHT_SHIFTS, RIGHT_CONSTANTS, (round) => 4 - round);
    const first = state[1] + left[2] + right[3];
    state[1] = state[2] + left[3] + right[4];
    state[2] = state[3] + left[4] + right[0];
    state[3] = state[4] + left[0] + right[1];
    state[4] = state[0] + left[1] + right[2];
    state[0] = first;
  }
  return storeLittleEndianWords(state);
}

export const RIPEMD160: HashAlgorithm = { blockSize: 64, digestSize: 20, digest: ripemd160 };
