const MASK = (1n << 64n) - 1n;

const IV: readonly bigint[] = [
  0x6a09e667f3bcc908n, 0xbb67ae8584caa73bn, 0x3c6ef372fe94f82bn, 0xa54ff53a5f1d36f1n,
  0x510e527fade682d1n, 0x9b05688c2b3e6c1fn, 0x1f83d9abfb41bd6bn, 0x5be0cd19137e2179n,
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

const rotr = (value: bigint, bits: bigint): bigint => ((value >> bits) | (value << (64n - bits))) & MASK;

function compress(h: bigint[], block: Uint8Array, counter: bigint, last: boolean): void {
  const m: bigint[] = [];
  for (let word = 0; word < 16; word++) {
    let value = 0n;
    for (let byte = 7; byte >= 0; byte--) value = (value << 8n) | BigInt(block[word * 8 + byte]);
    m.push(value);
  }
  const v = [...h, ...IV];
  v[12] ^= counter & MASK;
  v[13] ^= counter >> 64n;
  if (last) v[14] ^= MASK;
  const mix = (a: number, b: number, c: number, d: number, x: bigint, y: bigint): void => {
    v[a] = (v[a] + v[b] + x) & MASK;
    v[d] = rotr(v[d] ^ v[a], 32n);
    v[c] = (v[c] + v[d]) & MASK;
    v[b] = rotr(v[b] ^ v[c], 24n);
    v[a] = (v[a] + v[b] + y) & MASK;
    v[d] = rotr(v[d] ^ v[a], 16n);
    v[c] = (v[c] + v[d]) & MASK;
    v[b] = rotr(v[b] ^ v[c], 63n);
  };
  for (let round = 0; round < 12; round++) {
    const s = SIGMA[round % 10];
    mix(0, 4, 8, 12, m[s[0]], m[s[1]]);
    mix(1, 5, 9, 13, m[s[2]], m[s[3]]);
    mix(2, 6, 10, 14, m[s[4]], m[s[5]]);
    mix(3, 7, 11, 15, m[s[6]], m[s[7]]);
    mix(0, 5, 10, 15, m[s[8]], m[s[9]]);
    mix(1, 6, 11, 12, m[s[10]], m[s[11]]);
    mix(2, 7, 8, 13, m[s[12]], m[s[13]]);
    mix(3, 4, 9, 14, m[s[14]], m[s[15]]);
  }
  for (let index = 0; index < 8; index++) h[index] ^= v[index] ^ v[index + 8];
}

export interface Blake2Parameters { readonly key?: Uint8Array; readonly salt?: Uint8Array; readonly custom?: Uint8Array }

const KEYED_BLOCK = 128;
const FIELD = 16;

function parameterWords(bytes: Uint8Array | undefined): readonly [bigint, bigint] {
  const field = new Uint8Array(FIELD);
  field.set(bytes ?? new Uint8Array(0));
  const view = new DataView(field.buffer);
  return [view.getBigUint64(0, true), view.getBigUint64(8, true)];
}

function keyedInput(key: Uint8Array | undefined, input: Uint8Array): Uint8Array {
  if (key === undefined || key.length === 0) return input;
  const out = new Uint8Array(KEYED_BLOCK + input.length);
  out.set(key, 0);
  out.set(input, KEYED_BLOCK);
  return out;
}

export function blake2b(message: Uint8Array, outputBytes = 64, parameters: Blake2Parameters = {}): Uint8Array {
  const input = keyedInput(parameters.key, message);
  const h = [...IV];
  h[0] ^= 0x01010000n ^ BigInt(outputBytes) ^ (BigInt(parameters.key?.length ?? 0) << 8n);
  parameterWords(parameters.salt).forEach((word, index) => { h[4 + index] ^= word; });
  parameterWords(parameters.custom).forEach((word, index) => { h[6 + index] ^= word; });
  const total = input.length;
  let offset = 0;
  while (total - offset > 128) {
    compress(h, input.subarray(offset, offset + 128), BigInt(offset + 128), false);
    offset += 128;
  }
  const tail = new Uint8Array(128);
  tail.set(input.subarray(offset));
  compress(h, tail, BigInt(total), true);
  const out = new Uint8Array(64);
  h.forEach((word, index) => { for (let byte = 0; byte < 8; byte++) out[index * 8 + byte] = Number((word >> BigInt(8 * byte)) & 0xffn); });
  return out.slice(0, outputBytes);
}
