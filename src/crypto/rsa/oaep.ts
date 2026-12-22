import type { HashAlgorithm } from '@/crypto/hash';
import { mgf1 } from './pss';
import {
  beToBig, bigToBe, byteLength, defaultRandom, modPow, type RandomBytes, type RsaPrivateKey, type RsaPublicKey,
} from './rsa';

const EMPTY_LABEL = new Uint8Array(0);

function masked(data: Uint8Array, mask: Uint8Array): Uint8Array {
  return data.map((byte, index) => byte ^ mask[index]);
}

export function rsaOaepEncrypt(
  key: RsaPublicKey, message: Uint8Array, hash: HashAlgorithm, mgfHash: HashAlgorithm = hash, random: RandomBytes = defaultRandom,
): Uint8Array {
  const k = byteLength(key.n);
  if (message.length > k - 2 * hash.digestSize - 2) throw new RangeError('RSA: message too long');
  const db = new Uint8Array(k - hash.digestSize - 1);
  db.set(hash.digest(EMPTY_LABEL), 0);
  db[db.length - message.length - 1] = 0x01;
  db.set(message, db.length - message.length);
  const seed = random(hash.digestSize);
  const maskedDb = masked(db, mgf1(mgfHash, seed, db.length));
  const em = new Uint8Array(k);
  em.set(masked(seed, mgf1(mgfHash, maskedDb, seed.length)), 1);
  em.set(maskedDb, 1 + seed.length);
  return bigToBe(modPow(beToBig(em), key.e, key.n), k);
}

export function rsaOaepDecrypt(
  key: RsaPrivateKey, ciphertext: Uint8Array, hash: HashAlgorithm, mgfHash: HashAlgorithm = hash,
): Uint8Array | null {
  const k = byteLength(key.n);
  const c = beToBig(ciphertext);
  if (ciphertext.length !== k || c >= key.n || k < 2 * hash.digestSize + 2) return null;
  const em = bigToBe(modPow(c, key.d, key.n), k);
  const maskedDb = em.subarray(1 + hash.digestSize);
  const seed = masked(em.subarray(1, 1 + hash.digestSize), mgf1(mgfHash, maskedDb, hash.digestSize));
  const db = masked(maskedDb, mgf1(mgfHash, seed, maskedDb.length));
  const expected = hash.digest(EMPTY_LABEL);
  if (em[0] !== 0 || expected.some((byte, index) => db[index] !== byte)) return null;
  const separator = db.findIndex((byte, index) => index >= expected.length && byte !== 0);
  return separator < 0 || db[separator] !== 0x01 ? null : db.slice(separator + 1);
}
