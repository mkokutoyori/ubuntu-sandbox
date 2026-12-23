import { loadLittleEndianWords, padWithBitLength, storeLittleEndianWords } from './littleEndianWords';

const BLOCK_SIZE = 128;
const VERSION = 1;
const PASSES = 3;
const DIGEST_BITS = 256;

const INITIAL = [0x243f6a88, 0x85a308d3, 0x13198a2e, 0x03707344, 0xa4093822, 0x299f31d0, 0x082efa98, 0xec4e6c89];

const WORD_ORDER = [
  5, 14, 26, 18, 11, 28, 7, 16, 0, 23, 20, 22, 1, 10, 4, 8,
  30, 3, 21, 9, 17, 24, 29, 6, 19, 12, 15, 13, 2, 25, 31, 27,
  19, 9, 4, 20, 28, 17, 8, 22, 29, 14, 25, 12, 24, 30, 16, 26,
  31, 15, 7, 3, 1, 0, 18, 27, 13, 6, 21, 10, 23, 11, 5, 2,
];

const CONSTANTS = [
  0x452821e6, 0x38d01377, 0xbe5466cf, 0x34e90c6c, 0xc0ac29b7, 0xc97c50dd, 0x3f84d5b5, 0xb5470917,
  0x9216d5d9, 0x8979fb1b, 0xd1310ba6, 0x98dfb5ac, 0x2ffd72db, 0xd01adfb7, 0xb8e1afed, 0x6a267e96,
  0xba7c9045, 0xf12c7f99, 0x24a19947, 0xb3916cf7, 0x0801f2e2, 0x858efc16, 0x636920d8, 0x71574e69,
  0xa458fea3, 0xf4933d7e, 0x0d95748f, 0x728eb658, 0x718bcd58, 0x82154aee, 0x7b54a41d, 0xc25a59b5,
  0x9c30d539, 0x2af26013, 0xc5d1b023, 0x286085f0, 0xca417918, 0xb8db38ef, 0x8e79dcb0, 0x603a180e,
  0x6c9e0e8b, 0xb01e8a3e, 0xd71577c1, 0xbd314b27, 0x78af2fda, 0x55605c60, 0xe65525f3, 0xaa55ab94,
  0x57489862, 0x63e81440, 0x55ca396a, 0x2aab10b6, 0xb4cc5c34, 0x1141e8ce, 0xa15486af, 0x7c72e993,
  0xb3ee1411, 0x636fbc2a, 0x2ba9c55d, 0x741831f6, 0xce5c3e16, 0x9b87931e, 0xafd6ba33, 0x6c24cf5c,
];

const rotateRight = (value: number, count: number): number => (value >>> count) | (value << (32 - count));

function firstPass(t: Int32Array, at: number): number {
  const x6 = t[(at + 2) & 7], x5 = t[(at + 1) & 7], x4 = t[(at + 4) & 7], x3 = t[(at + 6) & 7];
  const x2 = t[(at + 7) & 7], x1 = t[(at + 3) & 7], x0 = t[(at + 5) & 7];
  return (x1 & (x4 ^ x0)) ^ (x2 & x5) ^ (x3 & x6) ^ x0;
}

function secondPass(t: Int32Array, at: number): number {
  const x6 = t[(at + 5) & 7], x5 = t[(at + 3) & 7], x4 = t[(at + 2) & 7], x3 = t[(at + 1) & 7];
  const x2 = t[(at + 6) & 7], x1 = t[(at + 4) & 7], x0 = t[(at + 7) & 7];
  return (x2 & ((x1 & ~x3) ^ (x4 & x5) ^ x6 ^ x0)) ^ (x4 & (x1 ^ x5)) ^ (x3 & x5) ^ x0;
}

function thirdPass(t: Int32Array, at: number): number {
  const x6 = t[(at + 7) & 7], x5 = t[(at + 2) & 7], x4 = t[(at + 3) & 7], x3 = t[(at + 4) & 7];
  const x2 = t[(at + 5) & 7], x1 = t[(at + 6) & 7], x0 = t[(at + 1) & 7];
  return (x3 & ((x1 & x2) ^ x6 ^ x0)) ^ (x1 & x4) ^ (x2 & x5) ^ x0;
}

function compress(digest: Int32Array, block: Int32Array): void {
  const t = Int32Array.from(digest);
  for (let step = 0; step < 96; step++) {
    const target = 7 - (step & 7);
    const mixed = step < 32 ? firstPass(t, target) : step < 64 ? secondPass(t, target) : thirdPass(t, target);
    const addition = step < 32 ? block[step] : block[WORD_ORDER[step - 32]] + CONSTANTS[step - 32];
    t[target] = rotateRight(mixed, 7) + rotateRight(t[target], 11) + addition;
  }
  for (let word = 0; word < 8; word++) digest[word] += t[word];
}

export function haval256(input: Uint8Array): Uint8Array {
  const padded = padWithBitLength(input, BLOCK_SIZE, 0x01, BLOCK_SIZE - 8, 2);
  padded[padded.length - 10] = ((DIGEST_BITS & 3) << 6) | (PASSES << 3) | VERSION;
  padded[padded.length - 9] = DIGEST_BITS >> 2;
  const digest = Int32Array.from(INITIAL);
  const block = new Int32Array(32);
  for (let offset = 0; offset < padded.length; offset += BLOCK_SIZE) {
    loadLittleEndianWords(block, padded, offset);
    compress(digest, block);
  }
  return storeLittleEndianWords(digest);
}
