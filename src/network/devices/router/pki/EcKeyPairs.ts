import { P256, P384, P521, materialToEcPrivate, type NistCurve } from '@/crypto/ecc';
import { encodePublicKeySpki } from '@/network/pki/der/KeyDer';
import { PkiKeyPair, publicKeyOf, type PkiPrivateKey } from '@/network/pki/PkiKeyPair';
import { groupedHex } from '../../../ipsec/RsaPublicKeyDer';

export const EC_KEY_SIZES = [256, 384, 521] as const;
export type EcKeySize = typeof EC_KEY_SIZES[number];

const CURVES: Readonly<Record<EcKeySize, NistCurve>> = { 256: P256, 384: P384, 521: P521 };

export interface CryptoEcKey {
  readonly label: string;
  readonly size: EcKeySize;
  readonly generatedAtMs: number;
  readonly exportable: boolean;
  readonly privateKey: PkiPrivateKey;
}

export type CryptoEdKey = Omit<CryptoEcKey, 'size'>;

export function generateEdKey(label: string, now: number): CryptoEdKey {
  return { label, generatedAtMs: now, exportable: true, privateKey: PkiKeyPair.generate('ed25519').privateKey };
}

export function generateEcKey(label: string, size: EcKeySize, exportable: boolean, now: number): CryptoEcKey {
  const { privateKey } = PkiKeyPair.generate('ecdsa', undefined, undefined, CURVES[size]);
  return { label, size, generatedAtMs: now, exportable, privateKey };
}

export function ecKeySizeOf(key: PkiPrivateKey): EcKeySize | null {
  const curve = materialToEcPrivate(key.material)?.curve;
  return EC_KEY_SIZES.find((size) => CURVES[size] === curve) ?? null;
}

export function withEcKey<Key extends CryptoEdKey>(keys: readonly Key[], added: Key): Key[] {
  return [...keys.filter((key) => key.label !== added.label), added];
}

export function describeEcKey(key: CryptoEcKey, date: (ms: number) => string): string {
  const curve = key.size === 256 ? '' : `      p${key.size} curve`;
  return [
    `% Key pair was generated at: ${date(key.generatedAtMs)}`,
    `Key name: ${key.label}`,
    `Key type: EC KEYS${curve}`,
    ' Storage Device: private-config',
    ' Usage: Signature Key',
    key.exportable ? ' Key is exportable.' : ' Key is not exportable.',
    ' Key Data:',
    ...groupedHex(encodePublicKeySpki(publicKeyOf(key.privateKey))).map((row) => `  ${row}`),
  ].join('\n');
}
