import { concatBytes } from '../encoding';
import { aesEncryptBlock, aesDecryptBlock } from './aes';

const DEFAULT_IV = Uint8Array.from([0xa6, 0xa6, 0xa6, 0xa6, 0xa6, 0xa6, 0xa6, 0xa6]);
const DEFAULT_ALTERNATIVE_IV = Uint8Array.from([0xa6, 0x59, 0x59, 0xa6]);

export function aesKeyWrap(kek: Uint8Array, plaintext: Uint8Array, iv: Uint8Array = DEFAULT_IV): Uint8Array {
  if (plaintext.length < 16 || plaintext.length % 8 !== 0) throw new Error('key wrap input must be at least 16 bytes and a multiple of 8');
  const n = plaintext.length / 8;
  let a = Uint8Array.from(iv);
  const r = Array.from({ length: n }, (_, i) => plaintext.slice(i * 8, i * 8 + 8));
  for (let j = 0; j <= 5; j++) {
    for (let i = 1; i <= n; i++) {
      const block = new Uint8Array(16);
      block.set(a, 0);
      block.set(r[i - 1], 8);
      const encrypted = aesEncryptBlock(kek, block);
      const counter = n * j + i;
      a = encrypted.slice(0, 8);
      for (let k = 0; k < 4; k++) a[7 - k] ^= (counter >>> (8 * k)) & 0xff;
      r[i - 1] = encrypted.slice(8, 16);
    }
  }
  const out = new Uint8Array(8 * (n + 1));
  out.set(a, 0);
  r.forEach((block, index) => out.set(block, 8 * (index + 1)));
  return out;
}

export function aesKeyUnwrap(kek: Uint8Array, wrapped: Uint8Array, iv: Uint8Array = DEFAULT_IV): Uint8Array | null {
  const opened = unwrapped(kek, wrapped);
  return opened !== null && opened.integrity.every((byte, index) => byte === iv[index]) ? opened.plaintext : null;
}

function unwrapped(kek: Uint8Array, wrapped: Uint8Array): { readonly integrity: Uint8Array; readonly plaintext: Uint8Array } | null {
  if (wrapped.length < 24 || wrapped.length % 8 !== 0) return null;
  const n = wrapped.length / 8 - 1;
  let a = wrapped.slice(0, 8);
  const r = Array.from({ length: n }, (_, i) => wrapped.slice(8 * (i + 1), 8 * (i + 2)));
  for (let j = 5; j >= 0; j--) {
    for (let i = n; i >= 1; i--) {
      const counter = n * j + i;
      const block = new Uint8Array(16);
      const masked = Uint8Array.from(a);
      for (let k = 0; k < 4; k++) masked[7 - k] ^= (counter >>> (8 * k)) & 0xff;
      block.set(masked, 0);
      block.set(r[i - 1], 8);
      const decrypted = aesDecryptBlock(kek, block);
      a = decrypted.slice(0, 8);
      r[i - 1] = decrypted.slice(8, 16);
    }
  }
  const out = new Uint8Array(8 * n);
  r.forEach((block, index) => out.set(block, 8 * index));
  return { integrity: a, plaintext: out };
}

export function aesKeyWrapPadded(kek: Uint8Array, plaintext: Uint8Array, iv: Uint8Array = DEFAULT_ALTERNATIVE_IV): Uint8Array {
  const integrity = new Uint8Array(8);
  integrity.set(iv, 0);
  new DataView(integrity.buffer).setUint32(4, plaintext.length);
  const padded = new Uint8Array(Math.ceil(plaintext.length / 8) * 8);
  padded.set(plaintext, 0);
  return padded.length === 8 ? aesEncryptBlock(kek, concatBytes([integrity, padded])) : aesKeyWrap(kek, padded, integrity);
}

export function aesKeyUnwrapPadded(kek: Uint8Array, wrapped: Uint8Array, iv: Uint8Array = DEFAULT_ALTERNATIVE_IV): Uint8Array | null {
  const single = wrapped.length === 16 ? aesDecryptBlock(kek, wrapped) : null;
  const opened = single === null ? unwrapped(kek, wrapped) : { integrity: single.slice(0, 8), plaintext: single.slice(8) };
  if (opened === null || !iv.every((byte, index) => byte === opened.integrity[index])) return null;
  const length = new DataView(opened.integrity.buffer, opened.integrity.byteOffset).getUint32(4);
  const excess = opened.plaintext.length - length;
  return excess < 0 || excess > 7 || opened.plaintext.subarray(length).some((byte) => byte !== 0) ? null : opened.plaintext.slice(0, length);
}
