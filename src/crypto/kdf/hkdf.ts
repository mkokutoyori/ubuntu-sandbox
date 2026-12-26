import { concatBytes } from '../encoding';
import type { HashAlgorithm } from '../hash';
import { hmac } from '../mac/hmac';

const MOST_BLOCKS = 255;

export function hkdfExtract(hash: HashAlgorithm, salt: Uint8Array, inputKeyMaterial: Uint8Array): Uint8Array {
  return hmac(hash, salt, inputKeyMaterial);
}

export function hkdfExpand(hash: HashAlgorithm, pseudoRandomKey: Uint8Array, info: Uint8Array, length: number): Uint8Array {
  if (length > MOST_BLOCKS * hash.digestSize) throw new RangeError('HKDF: requested length too large');
  const out = new Uint8Array(length);
  let previous = new Uint8Array(0);
  for (let written = 0, counter = 1; written < length; written += previous.length, counter++) {
    previous = Uint8Array.from(hmac(hash, pseudoRandomKey, concatBytes([previous, info, Uint8Array.of(counter)])));
    out.set(previous.subarray(0, length - written), written);
  }
  return out;
}
