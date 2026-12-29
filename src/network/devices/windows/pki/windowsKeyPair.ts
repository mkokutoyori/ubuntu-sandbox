import { NIST_CURVES } from '@/crypto/ecc/nistCurves';
import { PkiKeyPair } from '@/network/pki/PkiKeyPair';

export interface WindowsKeySpecification {
  readonly algorithm: 'rsa' | 'ecdsa';
  readonly keyLength: number;
}

export function windowsKeyPair({ algorithm, keyLength }: WindowsKeySpecification): PkiKeyPair {
  if (algorithm === 'rsa') return PkiKeyPair.generate('rsa', keyLength);
  const curve = Object.entries(NIST_CURVES).find(([name]) => name === `nistp${keyLength}`)?.[1];
  return PkiKeyPair.generate('ecdsa', keyLength, undefined, curve);
}
