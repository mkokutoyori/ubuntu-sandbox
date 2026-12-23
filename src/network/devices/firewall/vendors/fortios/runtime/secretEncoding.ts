import { utf8ToBytes, bytesToUtf8, base64ToBytes, bytesToBase64 } from '@/crypto/encoding';

export const ENC_PREFIX = 'ENC ';

const OBFUSCATION_KEY = utf8ToBytes('FortiOS-simulated-secret');

function mask(bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(bytes.length);
  for (let index = 0; index < bytes.length; index++) {
    out[index] = bytes[index] ^ OBFUSCATION_KEY[index % OBFUSCATION_KEY.length];
  }
  return out;
}

const CIPHERTEXT_BYTES = 156;

export function encodeSecret(clear: string): string {
  const bytes = utf8ToBytes(clear);
  const padded = new Uint8Array(Math.max(CIPHERTEXT_BYTES, bytes.length));
  padded.set(bytes);
  return bytesToBase64(mask(padded));
}

export function decodeSecret(encoded: string): string | null {
  try {
    const bytes = mask(base64ToBytes(encoded.trim()));
    const end = bytes.indexOf(0);
    return bytesToUtf8(end < 0 ? bytes : bytes.slice(0, end));
  } catch {
    return null;
  }
}

export function isEncodedSecret(value: string): boolean {
  return value.startsWith(ENC_PREFIX);
}

export function clearOf(value: string): string {
  if (!isEncodedSecret(value)) return value;
  return decodeSecret(value.slice(ENC_PREFIX.length)) ?? value;
}
