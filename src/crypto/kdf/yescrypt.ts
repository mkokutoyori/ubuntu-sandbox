import { SHA256 } from '../hash';
import { sha256 } from '../hash/sha256';
import { hmac } from '../mac';
import { utf8ToBytes } from '../encoding';
import { pbkdf2 } from './pbkdf2';
import { bytesToWordsLE, salsa20Core, wordsToBytesLE } from './scrypt';

export const YESCRYPT_WORM = 0x001;
export const YESCRYPT_RW = 0x002;
export const YESCRYPT_RW_FLAVOR_MASK = 0x3fc;
export const YESCRYPT_DEFAULTS = 0x0b6;
const YESCRYPT_MODE_MASK = 0x003;
const YESCRYPT_PREHASH = 0x10000000;

export interface YescryptParameters {
  readonly flags: number;
  readonly N: number;
  readonly r: number;
  readonly p: number;
  readonly t: number;
}

const PWX_WORDS = 16;
const PWX_ROUNDS = 6;
const PWX_LANES = 4;
const SBOX_WORDS = 1024;
const SBOX_MASK = 0xff0;
const SBOX_SPLIT = 2 * SBOX_WORDS;
const DERIVED_KEY_LENGTH = 32;
const MAX_MEMORY_WORDS = 0x10000000;

class PwxformContext {
  readonly S = new Int32Array(3 * SBOX_WORDS);
  s0 = SBOX_SPLIT;
  s1 = SBOX_WORDS;
  s2 = 0;
  w = 0;

  transform(X: Int32Array): void {
    const { S, s0, s1, s2 } = this;
    let w = this.w;
    for (let round = 0; round < PWX_ROUNDS; round++) {
      const stores = round !== 0 && round !== PWX_ROUNDS - 1;
      for (let lane = 0; lane < PWX_LANES; lane++) {
        const at = lane * 4;
        const p0 = s0 + ((X[at] & SBOX_MASK) >>> 2);
        const p1 = s1 + ((X[at + 1] & SBOX_MASK) >>> 2);
        for (let k = 0; k < 4; k += 2) {
          const low = X[at + k];
          const high = X[at + k + 1];
          const ll = low & 0xffff;
          const lh = low >>> 16;
          const hl = high & 0xffff;
          const hh = high >>> 16;
          const inner = Math.imul(lh, hl);
          const middle = (Math.imul(ll, hl) >>> 16) + (inner & 0xffff) + (Math.imul(ll, hh) & 0xffff);
          const added = S[p0 + k];
          const sumLow = (Math.imul(low, high) + added) | 0;
          const carry = (sumLow >>> 0) < (added >>> 0) ? 1 : 0;
          const sumHigh = (Math.imul(lh, hh) + (inner >>> 16) + (Math.imul(ll, hh) >>> 16) + (middle >>> 16) + S[p0 + k + 1] + carry) | 0;
          const outLow = sumLow ^ S[p1 + k];
          const outHigh = sumHigh ^ S[p1 + k + 1];
          X[at + k] = outLow;
          X[at + k + 1] = outHigh;
          if (stores) {
            S[s2 + w] = outLow;
            S[s2 + w + 1] = outHigh;
            w += 2;
          }
        }
      }
    }
    this.s0 = s2;
    this.s1 = s0;
    this.s2 = s1;
    this.w = w & (SBOX_WORDS - 1);
  }
}

const unshuffled = new Uint32Array(16);

function shuffledSalsa(B: Int32Array, offset: number, rounds: number): void {
  for (let i = 0; i < 16; i++) unshuffled[(i * 5) % 16] = B[offset + i];
  salsa20Core(unshuffled, rounds);
  for (let i = 0; i < 16; i++) B[offset + i] = unshuffled[(i * 5) % 16];
}

const pwxBlock = new Int32Array(PWX_WORDS);

function blockMixPwxform(B: Int32Array, context: PwxformContext, r: number): void {
  const blocks = 2 * r;
  const last = (blocks - 1) * PWX_WORDS;
  for (let k = 0; k < PWX_WORDS; k++) pwxBlock[k] = B[last + k];
  for (let i = 0; i < blocks; i++) {
    const at = i * PWX_WORDS;
    for (let k = 0; k < PWX_WORDS; k++) pwxBlock[k] ^= B[at + k];
    context.transform(pwxBlock);
    for (let k = 0; k < PWX_WORDS; k++) B[at + k] = pwxBlock[k];
  }
  shuffledSalsa(B, last, 2);
}

function blockMixSalsa(B: Int32Array, Y: Int32Array, r: number): void {
  const X = new Int32Array(16);
  for (let k = 0; k < 16; k++) X[k] = B[(2 * r - 1) * 16 + k];
  for (let i = 0; i < 2 * r; i++) {
    for (let k = 0; k < 16; k++) X[k] ^= B[i * 16 + k];
    shuffledSalsa(X, 0, 8);
    Y.set(X, i * 16);
  }
  for (let i = 0; i < r; i++) {
    B.set(Y.subarray(2 * i * 16, (2 * i + 1) * 16), i * 16);
    B.set(Y.subarray((2 * i + 1) * 16, (2 * i + 2) * 16), (i + r) * 16);
  }
}

function largestPowerOfTwo(value: number): number {
  return 2 ** (31 - Math.clz32(value));
}

function shuffleIn(B: Int32Array, X: Int32Array, r: number): void {
  for (let k = 0; k < 2 * r; k++) for (let i = 0; i < 16; i++) X[k * 16 + i] = B[k * 16 + ((i * 5) % 16)];
}

function shuffleOut(X: Int32Array, B: Int32Array, r: number): void {
  for (let k = 0; k < 2 * r; k++) for (let i = 0; i < 16; i++) B[k * 16 + ((i * 5) % 16)] = X[k * 16 + i];
}

function mix(X: Int32Array, Y: Int32Array, r: number, context: PwxformContext | null): void {
  if (context === null) blockMixSalsa(X, Y, r);
  else blockMixPwxform(X, context, r);
}

function smix1(B: Int32Array, r: number, N: number, rw: boolean, V: Int32Array, context: PwxformContext | null): void {
  const words = 32 * r;
  const X = new Int32Array(words);
  const Y = new Int32Array(words);
  shuffleIn(B, X, r);
  for (let i = 0; i < N; i++) {
    V.set(X, i * words);
    if (rw && i > 1) {
      const n = largestPowerOfTwo(i);
      const from = ((X[words - 16] & (n - 1)) + (i - n)) * words;
      for (let k = 0; k < words; k++) X[k] ^= V[from + k];
    }
    mix(X, Y, r, context);
  }
  shuffleOut(X, B, r);
}

function smix2(B: Int32Array, r: number, N: number, loops: number, rw: boolean, V: Int32Array, context: PwxformContext | null): void {
  const words = 32 * r;
  const X = new Int32Array(words);
  const Y = new Int32Array(words);
  shuffleIn(B, X, r);
  for (let i = 0; i < loops; i++) {
    const from = (X[words - 16] & (N - 1)) * words;
    for (let k = 0; k < words; k++) X[k] ^= V[from + k];
    if (rw) V.set(X, from);
    mix(X, Y, r, context);
  }
  shuffleOut(X, B, r);
}

function loopCount(chunk: number, t: number, rw: boolean): number {
  if (rw) return t > 1 ? chunk * (t - 1) : Math.ceil((t === 1 ? chunk * 2 : chunk) / 3);
  if (t === 0) return chunk;
  return (t === 1 ? chunk + Math.ceil(chunk / 2) : chunk) * t;
}

function bytesOf(words: Int32Array): Uint8Array {
  return wordsToBytesLE(new Uint32Array(words.buffer, words.byteOffset, words.length));
}

const evenDown = (value: number): number => value - (value % 2);
const evenUp = (value: number): number => value + (value % 2);

function smix(B: Int32Array, { flags, N, r, p, t }: YescryptParameters, V: Int32Array, password: Uint8Array): Uint8Array {
  const rw = (flags & YESCRYPT_RW) !== 0;
  const words = 32 * r;
  const chunk = Math.floor(N / p);
  const all = loopCount(chunk, t, rw);
  const written = evenUp(rw ? Math.floor(all / p) : 0);
  const total = evenUp(all);
  const evenChunk = evenDown(chunk);
  const contexts: (PwxformContext | null)[] = [];
  let key = password;
  for (let i = 0; i < p; i++) {
    const start = i * evenChunk;
    const size = i < p - 1 ? evenChunk : N - start;
    const block = B.subarray(i * words, (i + 1) * words);
    const memory = V.subarray(start * words, (start + size) * words);
    const context = rw ? new PwxformContext() : null;
    contexts.push(context);
    if (context !== null) {
      smix1(block.subarray(0, 32), 1, context.S.length / 32, false, context.S, null);
      if (i === 0) key = hmac(SHA256, bytesOf(block.subarray(words - 16)), key);
    }
    smix1(block, r, size, rw, memory, context);
    smix2(block, r, largestPowerOfTwo(size), written, rw, memory, context);
  }
  for (let i = 0; i < p; i++) smix2(B.subarray(i * words, (i + 1) * words), r, N, total - written, false, V, contexts[i]);
  return key;
}

function validated({ flags, N, r, p, t }: YescryptParameters): void {
  const mode = flags & YESCRYPT_MODE_MASK;
  const known = mode === 0 ? flags === 0 && t === 0
    : mode === YESCRYPT_WORM ? flags === YESCRYPT_WORM
      : (flags & ~YESCRYPT_PREHASH) === YESCRYPT_DEFAULTS && N / p > 1;
  const sized = N > 1 && Number.isInteger(Math.log2(N)) && r >= 1 && p >= 1 && 32 * r * Math.max(N, p) <= MAX_MEMORY_WORDS;
  if (!known || !sized) throw new RangeError('yescrypt: invalid parameters');
}

function yescryptBody(passphrase: Uint8Array, salt: Uint8Array, parameters: YescryptParameters, length: number): Uint8Array {
  validated(parameters);
  const { flags, N, r, p } = parameters;
  const prehashes = (flags & YESCRYPT_PREHASH) !== 0;
  let password = flags === 0 ? passphrase : hmac(SHA256, utf8ToBytes(prehashes ? 'yescrypt-prehash' : 'yescrypt'), passphrase);
  const seed = pbkdf2(SHA256, password, salt, 1, 128 * r * p);
  const B = new Int32Array(bytesToWordsLE(seed).buffer);
  const V = new Int32Array(32 * r * N);
  if (flags !== 0) password = seed.slice(0, DERIVED_KEY_LENGTH);
  if ((flags & YESCRYPT_RW) !== 0) password = smix(B, parameters, V, password);
  else for (let i = 0; i < p; i++) smix(B.subarray(i * 32 * r, (i + 1) * 32 * r), { ...parameters, p: 1 }, V, password);
  const derived = pbkdf2(SHA256, password, bytesOf(B), 1, flags === 0 ? length : Math.max(length, DERIVED_KEY_LENGTH));
  if (flags === 0 || prehashes) return derived.slice(0, length);
  const storedKey = sha256(hmac(SHA256, derived.slice(0, DERIVED_KEY_LENGTH), utf8ToBytes('Client Key')));
  const out = derived.slice(0, length);
  out.set(storedKey.subarray(0, Math.min(length, DERIVED_KEY_LENGTH)));
  return out;
}

export function yescrypt(password: Uint8Array, salt: Uint8Array, parameters: YescryptParameters, length: number): Uint8Array {
  const { flags, N, r, p } = parameters;
  const prehashes = (flags & YESCRYPT_RW) !== 0 && p >= 1 && N / p >= 0x100 && (N / p) * r >= 0x20000;
  const key = prehashes
    ? yescryptBody(password, salt, { ...parameters, flags: flags | YESCRYPT_PREHASH, N: N / 64, t: 0 }, DERIVED_KEY_LENGTH)
    : password;
  return yescryptBody(key, salt, parameters, length);
}
