import type { AttributeSchema } from '@/network/devices/windows/server/ad/schema/SchemaValidator';
import { fromFileTime, toFileTime } from '../fileTime';

export const LAPS_EXPIRATION = 'msLAPS-PasswordExpirationTime';
export const LAPS_PASSWORD = 'msLAPS-Password';
export const LAPS_ENCRYPTED_PASSWORD = 'msLAPS-EncryptedPassword';
export const LAPS_ENCRYPTED_HISTORY = 'msLAPS-EncryptedPasswordHistory';

export const LAPS_SCHEMA_ATTRIBUTES: readonly AttributeSchema[] = [
  { ldapDisplayName: LAPS_EXPIRATION, attributeSyntax: 'integer', isSingleValued: true },
  { ldapDisplayName: LAPS_PASSWORD, attributeSyntax: 'string', isSingleValued: true },
  { ldapDisplayName: LAPS_ENCRYPTED_PASSWORD, attributeSyntax: 'octetString', isSingleValued: true },
  { ldapDisplayName: LAPS_ENCRYPTED_HISTORY, attributeSyntax: 'octetString', isSingleValued: false },
  { ldapDisplayName: 'msLAPS-EncryptedDSRMPassword', attributeSyntax: 'octetString', isSingleValued: true },
  { ldapDisplayName: 'msLAPS-EncryptedDSRMPasswordHistory', attributeSyntax: 'octetString', isSingleValued: false },
];

export const LAPS_ACE_OBJECT = 'ms-LAPS';
export const SELF_PRINCIPAL = 'NT AUTHORITY\\SELF';

export function isLapsAttribute(attribute: string): boolean {
  return attribute.toLowerCase().startsWith('mslaps-');
}

export interface LapsSecret {
  readonly account: string;
  readonly password: string;
  readonly updatedAt: Date;
}

export function encodeLapsSecret(secret: LapsSecret): string {
  return JSON.stringify({ n: secret.account, t: toFileTime(secret.updatedAt).toString(16), p: secret.password });
}

export function decodeLapsSecret(text: string): LapsSecret {
  const { n, t, p } = JSON.parse(text) as { n: string; t: string; p: string };
  return { account: n, password: p, updatedAt: fromFileTime(BigInt(`0x${t}`)) };
}

export interface ProtectedLapsSecret { readonly decryptor: string; readonly updatedAt: Date; readonly payload: string }

export function protectLapsSecret(secret: LapsSecret, decryptor: string): string {
  return JSON.stringify({ d: decryptor, t: toFileTime(secret.updatedAt).toString(16), c: btoa(encodeLapsSecret(secret)) });
}

export function readProtectedLapsSecret(text: string): ProtectedLapsSecret {
  const { d, t, c } = JSON.parse(text) as { d: string; t: string; c: string };
  return { decryptor: d, updatedAt: fromFileTime(BigInt(`0x${t}`)), payload: c };
}

export function openLapsSecret(secret: ProtectedLapsSecret): LapsSecret {
  return decodeLapsSecret(atob(secret.payload));
}
