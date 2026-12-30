export function littleEndian32(bytes: Uint8Array, offset: number): number {
  return word32(bytes, offset) >>> 0;
}

function word32(bytes: Uint8Array, offset: number): number {
  if (offset + 4 <= bytes.length) return bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16) | (bytes[offset + 3] << 24);
  let word = 0;
  for (let byte = 0; offset + byte < bytes.length; byte++) word |= bytes[offset + byte] << (8 * byte);
  return word;
}

export function sipHash24(data: Uint8Array, key: Uint8Array): Uint8Array {
  return sipHash(data, key);
}

export interface SipHashShape { readonly size?: 8 | 16; readonly compressionRounds?: number; readonly finalizationRounds?: number }

export function sipHash(data: Uint8Array, key: Uint8Array, shape: SipHashShape = {}): Uint8Array {
  const { size = 8, compressionRounds = 2, finalizationRounds = 4 } = shape;
  const long = size === 16;
  const k0l = word32(key, 0);
  const k0h = word32(key, 4);
  const k1l = word32(key, 8);
  const k1h = word32(key, 12);
  let v0l = 0x70736575 ^ k0l;
  let v0h = 0x736f6d65 ^ k0h;
  let v1l = 0x6e646f6d ^ k1l ^ (long ? 0xee : 0);
  let v1h = 0x646f7261 ^ k1h;
  let v2l = 0x6e657261 ^ k0l;
  let v2h = 0x6c796765 ^ k0h;
  let v3l = 0x79746573 ^ k1l;
  let v3h = 0x74656462 ^ k1h;

  const fullBlocks = data.length - (data.length % 8);
  const out = new Uint8Array(size);
  for (let offset = 0; offset <= fullBlocks + size; offset += 8) {
    const finalising = offset > fullBlocks;
    const extending = offset === fullBlocks + 16;
    const lengthByte = offset === fullBlocks ? data.length << 24 : 0;
    const blockLow = finalising ? 0 : word32(data, offset);
    const blockHigh = finalising ? 0 : word32(data, offset + 4) | lengthByte;
    if (extending) v1l ^= 0xdd;
    else if (finalising) v2l ^= long ? 0xee : 0xff;
    v3l ^= blockLow;
    v3h ^= blockHigh;
    for (let round = finalising ? finalizationRounds : compressionRounds; round > 0; round--) {
      let low = (v0l + v1l) | 0;
      let high = (v0h + v1h + carryOf(low, v1l)) | 0;
      let turned = (v1h << 13) | (v1l >>> 19);
      v1l = ((v1l << 13) | (v1h >>> 19)) ^ low;
      v1h = turned ^ high;
      v0l = high;
      v0h = low;

      low = (v2l + v3l) | 0;
      high = (v2h + v3h + carryOf(low, v3l)) | 0;
      turned = (v3h << 16) | (v3l >>> 16);
      v3l = ((v3l << 16) | (v3h >>> 16)) ^ low;
      v3h = turned ^ high;
      v2l = low;
      v2h = high;

      low = (v0l + v3l) | 0;
      high = (v0h + v3h + carryOf(low, v3l)) | 0;
      turned = (v3h << 21) | (v3l >>> 11);
      v3l = ((v3l << 21) | (v3h >>> 11)) ^ low;
      v3h = turned ^ high;
      v0l = low;
      v0h = high;

      low = (v2l + v1l) | 0;
      high = (v2h + v1h + carryOf(low, v1l)) | 0;
      turned = (v1h << 17) | (v1l >>> 15);
      v1l = ((v1l << 17) | (v1h >>> 15)) ^ low;
      v1h = turned ^ high;
      v2l = high;
      v2h = low;
    }
    v0l ^= blockLow;
    v0h ^= blockHigh;
    if (finalising) {
      writeWord32(out, extending ? 8 : 0, v0l ^ v1l ^ v2l ^ v3l);
      writeWord32(out, extending ? 12 : 4, v0h ^ v1h ^ v2h ^ v3h);
    }
  }
  return out;
}

function carryOf(sum: number, addend: number): 0 | 1 {
  return sum >>> 0 < addend >>> 0 ? 1 : 0;
}

function writeWord32(out: Uint8Array, at: number, word: number): void {
  out[at] = word;
  out[at + 1] = word >>> 8;
  out[at + 2] = word >>> 16;
  out[at + 3] = word >>> 24;
}
