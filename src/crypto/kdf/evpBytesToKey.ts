import { MD5, type HashAlgorithm } from '@/crypto/hash';

export function evpBytesToKey(
  password: Uint8Array, salt: Uint8Array, total: number, hash: HashAlgorithm = MD5, iterations = 1,
): Uint8Array {
  const out = new Uint8Array(total);
  let filled = 0;
  let previous = new Uint8Array(0);
  while (filled < total) {
    const input = new Uint8Array(previous.length + password.length + salt.length);
    input.set(previous, 0);
    input.set(password, previous.length);
    input.set(salt, previous.length + password.length);
    previous = hash.digest(input);
    for (let round = 1; round < iterations; round++) previous = hash.digest(previous);
    const n = Math.min(previous.length, total - filled);
    out.set(previous.subarray(0, n), filled);
    filled += n;
  }
  return out;
}
