import { ciscoAsaPbkdf2, isCiscoAsaPbkdf2, verifyCiscoAsaPbkdf2 } from '@/crypto/passwords';

export const ASA_PASSWORD_MIN = 3;
const PASSWORD_MAX = 127;

export function acceptableAsaPassword(password: string): boolean {
  return password.length >= ASA_PASSWORD_MIN && password.length <= PASSWORD_MAX && !/[\s?]/.test(password);
}

export function hashedAsaPassword(password: string): string {
  const salt = new Uint8Array(16);
  if (typeof globalThis.crypto?.getRandomValues === 'function') globalThis.crypto.getRandomValues(salt);
  return ciscoAsaPbkdf2(password, salt);
}

export function matchesAsaPassword(stored: string, typed: string): boolean {
  return isCiscoAsaPbkdf2(stored) ? verifyCiscoAsaPbkdf2(typed, stored) : stored === typed;
}
