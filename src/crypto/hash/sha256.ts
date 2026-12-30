/**
 * SHA-256 (FIPS 180-4) — a faithful, dependency-free implementation.
 *
 * Pure signed 32-bit integer arithmetic (`| 0`), so it behaves identically in
 * every JS engine. Operates on `Uint8Array` end to end.
 */

import { utf8ToBytes, bytesToHex } from '../encoding';
import type { HashAlgorithm } from './HashAlgorithm';

const BLOCK_SIZE = 64; // 512 bits
const DIGEST_SIZE = 32; // 256 bits

/** Round constants: first 32 bits of the fractional parts of the cube roots
 *  of the first 64 primes (FIPS 180-4 §4.2.2). */
const K = new Int32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
  0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
  0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
  0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
  0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
  0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const SHA256_IV: readonly number[] = [
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
];

const SHA224_IV: readonly number[] = [
  0xc1059ed8, 0x367cd507, 0x3070dd17, 0xf70e5939, 0xffc00b31, 0x68581511, 0x64f98fa7, 0xbefa4fa4,
];

/** Compute the raw 32-byte SHA-256 digest of `input` (input is not mutated). */
export function sha256(input: Uint8Array): Uint8Array {
  return wordsToBytes(sha2Words(input, SHA256_IV));
}

const SHA224_WORDS = 7;

export function sha224(input: Uint8Array): Uint8Array {
  return wordsToBytes(sha2Words(input, SHA224_IV).slice(0, SHA224_WORDS));
}

const schedule = new Int32Array(64);

function compress(state: Int32Array, data: Uint8Array, offset: number): void {
  const w = schedule;
  for (let i = 0, j = offset; i < 16; i++, j += 4) {
    w[i] = (data[j] << 24) | (data[j + 1] << 16) | (data[j + 2] << 8) | data[j + 3];
  }
  for (let i = 16; i < 64; i++) {
    const far = w[i - 15];
    const near = w[i - 2];
    const s0 = (far >>> 7 | far << 25) ^ (far >>> 18 | far << 14) ^ (far >>> 3);
    const s1 = (near >>> 17 | near << 15) ^ (near >>> 19 | near << 13) ^ (near >>> 10);
    w[i] = (((w[i - 16] + s0) | 0) + ((w[i - 7] + s1) | 0)) | 0;
  }

  let a = state[0], b = state[1], c = state[2], d = state[3];
  let e = state[4], f = state[5], g = state[6], h = state[7];
  for (let i = 0; i < 64; i++) {
    const S1 = (e >>> 6 | e << 26) ^ (e >>> 11 | e << 21) ^ (e >>> 25 | e << 7);
    const temp1 = (((((h + S1) | 0) + ((e & f) ^ (~e & g))) | 0) + ((K[i] + w[i]) | 0)) | 0;
    const S0 = (a >>> 2 | a << 30) ^ (a >>> 13 | a << 19) ^ (a >>> 22 | a << 10);
    const temp2 = (S0 + ((a & b) ^ (a & c) ^ (b & c))) | 0;
    h = g; g = f; f = e; e = (d + temp1) | 0;
    d = c; c = b; b = a; a = (temp1 + temp2) | 0;
  }

  state[0] += a; state[1] += b; state[2] += c; state[3] += d;
  state[4] += e; state[5] += f; state[6] += g; state[7] += h;
}

function sha2Words(input: Uint8Array, iv: readonly number[]): Int32Array {
  const state = Int32Array.from(iv);
  const lastBlock = input.length - (input.length % BLOCK_SIZE);
  for (let offset = 0; offset < lastBlock; offset += BLOCK_SIZE) compress(state, input, offset);
  const tail = paddedTail(input.subarray(lastBlock), input.length);
  for (let offset = 0; offset < tail.length; offset += BLOCK_SIZE) compress(state, tail, offset);
  return state;
}

/** Hex digest of a UTF-8 string — the common convenience path. */
export function sha256Hex(text: string): string {
  return bytesToHex(sha256(utf8ToBytes(text)));
}

/** Algorithm descriptor for HMAC / PBKDF2 (Dependency Inversion). */
export const SHA256: HashAlgorithm = {
  blockSize: BLOCK_SIZE,
  digestSize: DIGEST_SIZE,
  digest: sha256,
};

export const SHA224: HashAlgorithm = {
  blockSize: BLOCK_SIZE,
  digestSize: 28,
  digest: sha224,
};

/** Apply the SHA-2 length padding (the 0x80 byte, zero fill, 64-bit length). */
function paddedTail(remainder: Uint8Array, messageLength: number): Uint8Array {
  const bitLen = messageLength * 8;
  const tail = new Uint8Array(remainder.length + 9 <= BLOCK_SIZE ? BLOCK_SIZE : 2 * BLOCK_SIZE);
  tail.set(remainder);
  tail[remainder.length] = 0x80;
  // 64-bit big-endian bit length. JS bitwise ops are 32-bit, so split the word.
  const dv = new DataView(tail.buffer);
  dv.setUint32(tail.length - 8, Math.floor(bitLen / 0x100000000));
  dv.setUint32(tail.length - 4, bitLen >>> 0);
  return tail;
}

function wordsToBytes(words: Int32Array): Uint8Array {
  const out = new Uint8Array(words.length * 4);
  for (let i = 0; i < words.length; i++) {
    out[i * 4] = (words[i] >>> 24) & 0xff;
    out[i * 4 + 1] = (words[i] >>> 16) & 0xff;
    out[i * 4 + 2] = (words[i] >>> 8) & 0xff;
    out[i * 4 + 3] = words[i] & 0xff;
  }
  return out;
}
