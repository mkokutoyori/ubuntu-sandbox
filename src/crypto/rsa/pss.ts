import type { HashAlgorithm } from '@/crypto/hash';
import {
  beToBig, bigToBe, bitLength, byteLength, defaultRandom, modPow,
  type RandomBytes, type RsaPrivateKey, type RsaPublicKey,
} from './rsa';

export function mgf1(hash: HashAlgorithm, seed: Uint8Array, length: number): Uint8Array {
  const out = new Uint8Array(length);
  for (let counter = 0, offset = 0; offset < length; counter++) {
    const input = new Uint8Array(seed.length + 4);
    input.set(seed, 0);
    new DataView(input.buffer).setUint32(seed.length, counter);
    const block = hash.digest(input);
    const take = Math.min(block.length, length - offset);
    out.set(block.subarray(0, take), offset);
    offset += take;
  }
  return out;
}

const EIGHT_ZEROS = new Uint8Array(8);

function mHash(hash: HashAlgorithm, digest: Uint8Array, salt: Uint8Array): Uint8Array {
  const input = new Uint8Array(8 + hash.digestSize + salt.length);
  input.set(digest, 8);
  input.set(salt, 8 + hash.digestSize);
  input.set(EIGHT_ZEROS, 0);
  return hash.digest(input);
}

export function emsaPssEncode(
  digest: Uint8Array, emBits: number, hash: HashAlgorithm, saltLength: number, random: RandomBytes,
  maskHash: HashAlgorithm = hash,
): Uint8Array {
  const emLen = Math.ceil(emBits / 8);
  if (emLen < hash.digestSize + saltLength + 2) throw new RangeError('RSA-PSS: encoding error, modulus too small');
  const salt = random(saltLength);
  const h = mHash(hash, digest, salt);
  const db = new Uint8Array(emLen - hash.digestSize - 1);
  db[db.length - saltLength - 1] = 0x01;
  db.set(salt, db.length - saltLength);
  const mask = mgf1(maskHash, h, db.length);
  const maskedDb = db.map((byte, index) => byte ^ mask[index]);
  maskedDb[0] &= 0xff >> (8 * emLen - emBits);
  const em = new Uint8Array(emLen);
  em.set(maskedDb, 0);
  em.set(h, maskedDb.length);
  em[emLen - 1] = 0xbc;
  return em;
}

export type PssRecoveryFailure = 'first-octet' | 'last-octet' | 'salt-length' | 'size';

export function rsaPssRecoverSaltLength(key: RsaPublicKey, signature: Uint8Array, hash: HashAlgorithm, maskHash: HashAlgorithm = hash): number | PssRecoveryFailure {
  const k = byteLength(key.n);
  const s = beToBig(signature);
  if (signature.length !== k || s >= key.n) return 'size';
  const emBits = bitLength(key.n) - 1;
  const emLen = Math.ceil(emBits / 8);
  const em = bigToBe(modPow(s, key.e, key.n), k).subarray(k - emLen);
  const dbLength = emLen - hash.digestSize - 1;
  if ((em[0] & (0xff << (emBits & 7 || 8)) & 0xff) !== 0) return 'first-octet';
  if (dbLength < 1) return 'size';
  if (em[emLen - 1] !== 0xbc) return 'last-octet';
  const mask = mgf1(maskHash, em.subarray(dbLength, emLen - 1), dbLength);
  const db = em.subarray(0, dbLength).map((byte, index) => byte ^ mask[index]);
  db[0] &= 0xff >> (8 * emLen - emBits);
  const separator = db.findIndex((byte) => byte !== 0);
  return separator < 0 || db[separator] !== 0x01 ? 'salt-length' : dbLength - separator - 1;
}

export function emsaPssVerify(
  digest: Uint8Array, em: Uint8Array, emBits: number, hash: HashAlgorithm, saltLength: number,
  maskHash: HashAlgorithm = hash,
): boolean {
  const emLen = Math.ceil(emBits / 8);
  if (em.length !== emLen || emLen < hash.digestSize + saltLength + 2) return false;
  if (em[emLen - 1] !== 0xbc) return false;
  const maskedDb = em.subarray(0, emLen - hash.digestSize - 1);
  const h = em.subarray(emLen - hash.digestSize - 1, emLen - 1);
  const topMask = (0xff << (8 - (8 * emLen - emBits))) & 0xff;
  if ((maskedDb[0] & topMask) !== 0) return false;
  const mask = mgf1(maskHash, h, maskedDb.length);
  const db = maskedDb.map((byte, index) => byte ^ mask[index]);
  db[0] &= 0xff >> (8 * emLen - emBits);
  const padding = db.length - saltLength - 1;
  for (let i = 0; i < padding; i++) if (db[i] !== 0) return false;
  if (db[padding] !== 0x01) return false;
  const expected = mHash(hash, digest, db.subarray(db.length - saltLength));
  let diff = 0;
  for (let i = 0; i < h.length; i++) diff |= h[i] ^ expected[i];
  return diff === 0;
}

export function rsaPssSign(
  key: RsaPrivateKey, message: Uint8Array, hash: HashAlgorithm, saltLength: number = hash.digestSize,
  random: RandomBytes = defaultRandom, maskHash: HashAlgorithm = hash,
): Uint8Array {
  return rsaPssSignDigest(key, hash.digest(message), hash, saltLength, random, maskHash);
}

export function rsaPssSignDigest(
  key: RsaPrivateKey, digest: Uint8Array, hash: HashAlgorithm, saltLength: number, random: RandomBytes = defaultRandom,
  maskHash: HashAlgorithm = hash,
): Uint8Array {
  const modBits = bitLength(key.n);
  const em = emsaPssEncode(digest, modBits - 1, hash, saltLength, random, maskHash);
  return bigToBe(modPow(beToBig(em), key.d, key.n), byteLength(key.n));
}

export function rsaPssVerify(
  key: RsaPublicKey, message: Uint8Array, signature: Uint8Array, hash: HashAlgorithm,
  saltLength: number = hash.digestSize, maskHash: HashAlgorithm = hash,
): boolean {
  return rsaPssVerifyDigest(key, hash.digest(message), signature, hash, saltLength, maskHash);
}

export function rsaPssVerifyDigest(
  key: RsaPublicKey, digest: Uint8Array, signature: Uint8Array, hash: HashAlgorithm, saltLength: number,
  maskHash: HashAlgorithm = hash,
): boolean {
  const k = byteLength(key.n);
  if (signature.length !== k) return false;
  const s = beToBig(signature);
  if (s >= key.n) return false;
  const modBits = bitLength(key.n);
  const emLen = Math.ceil((modBits - 1) / 8);
  const m = bigToBe(modPow(s, key.e, key.n), k);
  return emsaPssVerify(digest, m.subarray(k - emLen), modBits - 1, hash, saltLength, maskHash);
}
