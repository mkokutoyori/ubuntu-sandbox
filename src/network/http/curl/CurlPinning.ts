import { sha256 } from '@/crypto/hash';
import { base64ToBytes, bytesToBase64, fileTextToBytes } from '@/crypto/encoding';

export const PINNED_KEY_MISMATCH = 'SSL: public key does not match pinned public key';

const SHA256_PREFIX = 'sha256//';

export function publicKeyHashLine(spki: Uint8Array): string {
  return ` public key hash: ${SHA256_PREFIX}${bytesToBase64(sha256(spki))}`;
}

function pemPublicKeyToDer(text: string): Uint8Array | null {
  const match = /-----BEGIN PUBLIC KEY-----([\s\S]*?)-----END PUBLIC KEY-----/.exec(text);
  if (match === null) return null;
  try {
    return base64ToBytes(match[1].replace(/\s+/g, ''));
  } catch {
    return null;
  }
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

export function pinnedKeyMatches(spec: string, spki: Uint8Array, readFile: (path: string) => string | null): boolean {
  if (spec.startsWith(SHA256_PREFIX)) {
    const digest = bytesToBase64(sha256(spki));
    return spec.split(';').some((entry) => entry.startsWith(SHA256_PREFIX) && entry.slice(SHA256_PREFIX.length) === digest);
  }
  const content = readFile(spec);
  if (content === null) return false;
  const raw = fileTextToBytes(content);
  if (raw.length === spki.length) return sameBytes(raw, spki);
  const der = pemPublicKeyToDer(content);
  return der !== null && sameBytes(der, spki);
}
