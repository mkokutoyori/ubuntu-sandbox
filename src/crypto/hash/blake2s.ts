const IV: readonly number[] = [
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
];

const SIGMA: readonly (readonly number[])[] = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
  [14, 10, 4, 8, 9, 15, 13, 6, 1, 12, 0, 2, 11, 7, 5, 3],
  [11, 8, 12, 0, 5, 2, 15, 13, 10, 14, 3, 6, 7, 1, 9, 4],
  [7, 9, 3, 1, 13, 12, 11, 14, 2, 6, 5, 10, 4, 0, 15, 8],
  [9, 0, 5, 7, 2, 4, 10, 15, 14, 1, 11, 12, 6, 8, 3, 13],
  [2, 12, 6, 10, 0, 11, 8, 3, 4, 13, 7, 5, 15, 14, 1, 9],
  [12, 5, 1, 15, 14, 13, 4, 10, 0, 7, 6, 3, 9, 2, 8, 11],
  [13, 11, 7, 14, 12, 1, 3, 9, 5, 0, 15, 4, 8, 6, 2, 10],
  [6, 15, 14, 9, 11, 3, 0, 8, 12, 2, 13, 7, 1, 4, 10, 5],
  [10, 2, 8, 4, 7, 6, 1, 5, 15, 11, 9, 14, 3, 12, 13, 0],
];

export const BLAKE2S_BLOCK_SIZE = 64;
export const BLAKE2S_MAX_OUTPUT = 32;
export const BLAKE2S_MAX_KEY = 32;

const rotr = (value: number, bits: number): number => ((value >>> bits) | (value << (32 - bits))) >>> 0;

function compress(h: Uint32Array, block: Uint8Array, counter: number, last: boolean): void {
  const m = new Uint32Array(16);
  for (let word = 0; word < 16; word++) {
    m[word] = (block[word * 4] | (block[word * 4 + 1] << 8) | (block[word * 4 + 2] << 16) | (block[word * 4 + 3] << 24)) >>> 0;
  }
  const v = new Uint32Array(16);
  v.set(h, 0);
  v.set(IV, 8);
  v[12] ^= counter >>> 0;
  v[13] ^= Math.floor(counter / 0x100000000) >>> 0;
  if (last) v[14] = ~v[14] >>> 0;
  const mix = (a: number, b: number, c: number, d: number, x: number, y: number): void => {
    v[a] = (v[a] + v[b] + x) >>> 0;
    v[d] = rotr(v[d] ^ v[a], 16);
    v[c] = (v[c] + v[d]) >>> 0;
    v[b] = rotr(v[b] ^ v[c], 12);
    v[a] = (v[a] + v[b] + y) >>> 0;
    v[d] = rotr(v[d] ^ v[a], 8);
    v[c] = (v[c] + v[d]) >>> 0;
    v[b] = rotr(v[b] ^ v[c], 7);
  };
  for (let round = 0; round < 10; round++) {
    const s = SIGMA[round];
    mix(0, 4, 8, 12, m[s[0]], m[s[1]]);
    mix(1, 5, 9, 13, m[s[2]], m[s[3]]);
    mix(2, 6, 10, 14, m[s[4]], m[s[5]]);
    mix(3, 7, 11, 15, m[s[6]], m[s[7]]);
    mix(0, 5, 10, 15, m[s[8]], m[s[9]]);
    mix(1, 6, 11, 12, m[s[10]], m[s[11]]);
    mix(2, 7, 8, 13, m[s[12]], m[s[13]]);
    mix(3, 4, 9, 14, m[s[14]], m[s[15]]);
  }
  for (let index = 0; index < 8; index++) h[index] = (h[index] ^ v[index] ^ v[index + 8]) >>> 0;
}

export interface Blake2sFields { readonly salt?: Uint8Array; readonly custom?: Uint8Array }

function parameterWords(bytes: Uint8Array | undefined): readonly [number, number] {
  const field = new Uint8Array(8);
  field.set(bytes ?? new Uint8Array(0));
  const view = new DataView(field.buffer);
  return [view.getUint32(0, true), view.getUint32(4, true)];
}

export class Blake2s {
  private readonly h = new Uint32Array(IV);
  private readonly buffer = new Uint8Array(BLAKE2S_BLOCK_SIZE);
  private buffered = 0;
  private counter = 0;

  constructor(private readonly outputBytes = BLAKE2S_MAX_OUTPUT, key: Uint8Array = new Uint8Array(0), { salt, custom }: Blake2sFields = {}) {
    if (outputBytes < 1 || outputBytes > BLAKE2S_MAX_OUTPUT) throw new RangeError('BLAKE2s: output must be 1 to 32 bytes');
    if (key.length > BLAKE2S_MAX_KEY) throw new RangeError('BLAKE2s: key must be at most 32 bytes');
    this.h[0] ^= 0x01010000 ^ (key.length << 8) ^ outputBytes;
    parameterWords(salt).forEach((word, index) => { this.h[4 + index] ^= word; });
    parameterWords(custom).forEach((word, index) => { this.h[6 + index] ^= word; });
    if (key.length > 0) {
      this.buffer.set(key);
      this.buffered = BLAKE2S_BLOCK_SIZE;
    }
  }

  update(data: Uint8Array): this {
    let offset = 0;
    while (offset < data.length) {
      if (this.buffered === BLAKE2S_BLOCK_SIZE) {
        this.counter += BLAKE2S_BLOCK_SIZE;
        compress(this.h, this.buffer, this.counter, false);
        this.buffered = 0;
      }
      const take = Math.min(BLAKE2S_BLOCK_SIZE - this.buffered, data.length - offset);
      this.buffer.set(data.subarray(offset, offset + take), this.buffered);
      this.buffered += take;
      offset += take;
    }
    return this;
  }

  digest(): Uint8Array {
    this.counter += this.buffered;
    this.buffer.fill(0, this.buffered);
    compress(this.h, this.buffer, this.counter, true);
    const out = new Uint8Array(BLAKE2S_MAX_OUTPUT);
    this.h.forEach((word, index) => {
      out[index * 4] = word & 0xff;
      out[index * 4 + 1] = (word >>> 8) & 0xff;
      out[index * 4 + 2] = (word >>> 16) & 0xff;
      out[index * 4 + 3] = (word >>> 24) & 0xff;
    });
    return out.slice(0, this.outputBytes);
  }
}

export function blake2s(
  input: Uint8Array, outputBytes = BLAKE2S_MAX_OUTPUT, key: Uint8Array = new Uint8Array(0), fields: Blake2sFields = {},
): Uint8Array {
  return new Blake2s(outputBytes, key, fields).update(input).digest();
}

export function hmacBlake2s(key: Uint8Array, data: Uint8Array, outputBytes = BLAKE2S_MAX_OUTPUT): Uint8Array {
  const block = new Uint8Array(BLAKE2S_BLOCK_SIZE);
  if (key.length > BLAKE2S_BLOCK_SIZE) block.set(blake2s(key)); else block.set(key);
  const inner = new Uint8Array(BLAKE2S_BLOCK_SIZE).map((_, index) => block[index] ^ 0x36);
  const outer = new Uint8Array(BLAKE2S_BLOCK_SIZE).map((_, index) => block[index] ^ 0x5c);
  const innerDigest = new Blake2s().update(inner).update(data).digest();
  return new Blake2s(outputBytes).update(outer).update(innerDigest).digest();
}
