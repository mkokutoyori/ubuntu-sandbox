import { concatBytes } from '../encoding';
import { MD5, SHA1, type HashAlgorithm } from '../hash';
import { hmac } from '../mac/hmac';

export function tlsPseudoRandom(hash: HashAlgorithm, secret: Uint8Array, seed: Uint8Array, length: number): Uint8Array {
  const out = new Uint8Array(length);
  let chained = seed;
  for (let produced = 0; produced < length; produced += hash.digestSize) {
    chained = hmac(hash, secret, chained);
    out.set(hmac(hash, secret, concatBytes([chained, seed])).subarray(0, length - produced), produced);
  }
  return out;
}

export function splitTlsPseudoRandom(secret: Uint8Array, seed: Uint8Array, length: number): Uint8Array {
  const half = Math.ceil(secret.length / 2);
  const md5 = tlsPseudoRandom(MD5, secret.subarray(0, half), seed, length);
  const sha1 = tlsPseudoRandom(SHA1, secret.subarray(secret.length - half), seed, length);
  return md5.map((byte, index) => byte ^ sha1[index]);
}
