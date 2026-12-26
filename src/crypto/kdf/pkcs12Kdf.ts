import { concatBytes } from '../encoding';
import type { HashAlgorithm } from '../hash';

export const PKCS12_KEY_ID = 1;
export const PKCS12_IV_ID = 2;
export const PKCS12_MAC_ID = 3;

export function pkcs12Password(password: string | null): Uint8Array {
  if (password === null) return new Uint8Array(0);
  const out = new Uint8Array(password.length * 2 + 2);
  for (let i = 0; i < password.length; i++) {
    out[2 * i] = password.charCodeAt(i) >> 8;
    out[2 * i + 1] = password.charCodeAt(i) & 0xff;
  }
  return out;
}

function repeatToMultiple(bytes: Uint8Array, block: number): Uint8Array {
  const out = new Uint8Array(block * Math.ceil(bytes.length / block));
  for (let i = 0; i < out.length; i++) out[i] = bytes[i % bytes.length];
  return out;
}

export function pkcs12Kdf(
  hash: HashAlgorithm, password: string | null, salt: Uint8Array, iterations: number, id: number, length: number,
): Uint8Array {
  return pkcs12KdfOfBytes(hash, pkcs12Password(password), salt, iterations, id, length);
}

export function pkcs12KdfOfBytes(
  hash: HashAlgorithm, password: Uint8Array, salt: Uint8Array, iterations: number, id: number, length: number,
): Uint8Array {
  const { blockSize, digestSize } = hash;
  const diversifier = new Uint8Array(blockSize).fill(id);
  const mixed = concatBytes([repeatToMultiple(salt, blockSize), repeatToMultiple(password, blockSize)]);
  const out = new Uint8Array(Math.ceil(length / digestSize) * digestSize);
  for (let block = 0; block * digestSize < length; block++) {
    let digest = concatBytes([diversifier, mixed]);
    for (let round = 0; round < iterations; round++) digest = hash.digest(digest);
    out.set(digest, block * digestSize);
    const spread = repeatToMultiple(digest, blockSize).subarray(0, blockSize);
    for (let offset = 0; offset < mixed.length; offset += blockSize) {
      let carry = 1;
      for (let i = blockSize - 1; i >= 0; i--) {
        const sum = mixed[offset + i] + spread[i] + carry;
        mixed[offset + i] = sum & 0xff;
        carry = sum >> 8;
      }
    }
  }
  return out.slice(0, length);
}
