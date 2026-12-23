import { hmac } from './hmac';
import { SHA1, SHA256, SHA512 } from '../hash';
import type { HashAlgorithm } from '../hash';

export type TotpAlgorithm = 'sha1' | 'sha256' | 'sha512';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Decode(text: string): Uint8Array {
  const clean = text.replace(/[\s=-]/g, '').toUpperCase();
  const out: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const char of clean) {
    const value = BASE32_ALPHABET.indexOf(char);
    if (value < 0) throw new Error(`invalid base32 character ${char}`);
    buffer = (buffer << 5) | value;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out.push((buffer >> bits) & 0xff);
    }
  }
  return Uint8Array.from(out);
}

export function base32Encode(bytes: Uint8Array): string {
  let out = '';
  let buffer = 0;
  let bits = 0;
  for (const byte of bytes) {
    buffer = ((buffer & 0xff) << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += BASE32_ALPHABET[(buffer >> bits) & 31];
    }
  }
  return bits > 0 ? out + BASE32_ALPHABET[(buffer << (5 - bits)) & 31] : out;
}

const ALGORITHMS: Readonly<Record<TotpAlgorithm, HashAlgorithm>> = { sha1: SHA1, sha256: SHA256, sha512: SHA512 };

function hashFor(algorithm: TotpAlgorithm): HashAlgorithm {
  return ALGORITHMS[algorithm];
}

export function hotp(secret: Uint8Array, counter: number, digits = 6, algorithm: TotpAlgorithm = 'sha1'): string {
  const message = new Uint8Array(8);
  let remaining = Math.floor(counter);
  for (let index = 7; index >= 0; index--) {
    message[index] = remaining % 256;
    remaining = Math.floor(remaining / 256);
  }
  const digest = hmac(hashFor(algorithm), secret, message);
  const offset = digest[digest.length - 1] & 0x0f;
  const binary = ((digest[offset] & 0x7f) << 24) | (digest[offset + 1] << 16) | (digest[offset + 2] << 8) | digest[offset + 3];
  return String(binary % 10 ** digits).padStart(digits, '0');
}

export function totp(
  secret: Uint8Array, atMs: number, options: { readonly stepSeconds?: number; readonly digits?: number; readonly algorithm?: TotpAlgorithm } = {},
): string {
  const step = options.stepSeconds ?? 30;
  return hotp(secret, Math.floor(atMs / 1000 / step), options.digits ?? 6, options.algorithm ?? 'sha1');
}

export function verifyTotp(
  secret: Uint8Array, code: string, atMs: number,
  options: { readonly stepSeconds?: number; readonly digits?: number; readonly algorithm?: TotpAlgorithm; readonly window?: number } = {},
): boolean {
  const window = options.window ?? 1;
  const step = options.stepSeconds ?? 30;
  for (let drift = -window; drift <= window; drift++) {
    if (totp(secret, atMs + drift * step * 1000, options) === code) return true;
  }
  return false;
}
