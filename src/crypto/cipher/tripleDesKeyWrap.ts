import { concatBytes } from '../encoding';
import { sha1 } from '../hash';
import { tripleDesCbcDecrypt, tripleDesCbcEncrypt } from './des';

const WRAP_IV = Uint8Array.from([0x4a, 0xdd, 0xa2, 0x2c, 0x79, 0xe8, 0x21, 0x05]);
const BLOCK = 8;

export function tripleDesKeyWrap(kek: Uint8Array, plaintext: Uint8Array, iv: Uint8Array): Uint8Array {
  const checked = concatBytes([plaintext, sha1(plaintext).subarray(0, BLOCK)]);
  const inner = concatBytes([iv, tripleDesCbcEncrypt(kek, iv, checked)]);
  return tripleDesCbcEncrypt(kek, WRAP_IV, inner.reverse());
}

export function tripleDesKeyUnwrap(kek: Uint8Array, wrapped: Uint8Array): Uint8Array | null {
  if (wrapped.length < 3 * BLOCK || wrapped.length % BLOCK !== 0) return null;
  const inner = tripleDesCbcDecrypt(kek, WRAP_IV, wrapped).reverse();
  const checked = tripleDesCbcDecrypt(kek, inner.slice(0, BLOCK), inner.slice(BLOCK));
  const plaintext = checked.slice(0, checked.length - BLOCK);
  return sha1(plaintext).subarray(0, BLOCK).every((byte, index) => byte === checked[plaintext.length + index]) ? plaintext : null;
}
