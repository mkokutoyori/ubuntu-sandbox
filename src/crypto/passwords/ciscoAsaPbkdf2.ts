import { base64ToBytes, bytesToBase64, utf8ToBytes } from '../encoding';
import { SHA512 } from '../hash';
import { pbkdf2 } from '../kdf';

const ITERATIONS = 5000;
const KEY_LENGTH = 16;
const SCHEME = /^\$sha512\$(\d+)\$([A-Za-z0-9+/=]+)\$([A-Za-z0-9+/=]+)$/;

export function ciscoAsaPbkdf2(password: string, salt: Uint8Array, iterations = ITERATIONS): string {
  const key = pbkdf2(SHA512, utf8ToBytes(password), salt, iterations, KEY_LENGTH);
  return `$sha512$${iterations}$${bytesToBase64(salt)}$${bytesToBase64(key)}`;
}

export function isCiscoAsaPbkdf2(stored: string): boolean { return SCHEME.test(stored); }

export function verifyCiscoAsaPbkdf2(password: string, stored: string): boolean {
  const parts = SCHEME.exec(stored);
  return parts !== null && ciscoAsaPbkdf2(password, base64ToBytes(parts[2]), Number(parts[1])) === stored;
}
