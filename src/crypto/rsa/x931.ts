import type { RsaDigestName, RsaPrivateKey, RsaPublicKey } from './rsa';
import { beToBig, bigToBe, byteLength, modPow } from './rsa';

const HASH_IDENTIFIERS: Partial<Record<RsaDigestName, number>> = { sha1: 0x33, sha256: 0x34, sha512: 0x35, sha384: 0x36 };
const TRAILER = 0xcc;

export function x931HashIdentifier(name: RsaDigestName | null): number | null {
  return name === null ? null : HASH_IDENTIFIERS[name] ?? null;
}

export function x931Pad(content: Uint8Array, length: number): Uint8Array | null {
  const filler = length - content.length - 2;
  if (filler < 0) return null;
  const block = new Uint8Array(length).fill(0xbb);
  block[0] = filler === 0 ? 0x6a : 0x6b;
  if (filler > 0) block[filler] = 0xba;
  block.set(content, length - content.length - 1);
  block[length - 1] = TRAILER;
  return block;
}

export function x931Unpad(block: Uint8Array): Uint8Array | null {
  if (block[block.length - 1] !== TRAILER) return null;
  if (block[0] === 0x6a) return block.slice(1, -1);
  if (block[0] !== 0x6b) return null;
  let index = 1;
  while (index < block.length - 1 && block[index] === 0xbb) index++;
  return block[index] === 0xba ? block.slice(index + 1, -1) : null;
}

export function x931Sign(key: RsaPrivateKey, content: Uint8Array): Uint8Array | null {
  const size = byteLength(key.n);
  const block = x931Pad(content, size);
  if (block === null) return null;
  const value = modPow(beToBig(block), key.d, key.n);
  return bigToBe(value < key.n - value ? value : key.n - value, size);
}

export function x931Recover(key: RsaPublicKey, signature: Uint8Array): Uint8Array | null {
  const value = beToBig(signature);
  if (value >= key.n) return null;
  const opened = modPow(value, key.e, key.n);
  return x931Unpad(bigToBe((opened & 0xfn) === 12n ? opened : key.n - opened, byteLength(key.n)));
}
