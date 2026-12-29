import { P256, P384, P521, materialToEcPrivate, type NistCurve } from '@/crypto/ecc';
import { systemRandom } from '@/crypto/random';
import { encodePublicKeySpki } from '@/network/pki/der/KeyDer';
import { PkiKeyPair, publicKeyOf, type PkiPrivateKey } from '@/network/pki/PkiKeyPair';
import { isEncryptedPrivateKeyPem, pemToPrivateKeyWithPassphrase, pemToPublicKey, publicKeyToPem, traditionalEncryptedKeyToPem } from '@/network/pki/pem';
import { groupedHex } from '../../../ipsec/RsaPublicKeyDer';
import { PEM_CIPHER_NAMES, passphraseProblem, type PemCipher } from './TrustpointPem';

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

export function generateEcKey(label: string, size: EcKeySize, exportable: boolean, now: number): CryptoEcKey {
  const { privateKey } = PkiKeyPair.generate('ecdsa', undefined, undefined, CURVES[size]);
  return { label, size, generatedAtMs: now, exportable, privateKey };
}

export function ecKeySizeOf(key: PkiPrivateKey): EcKeySize | null {
  const curve = materialToEcPrivate(key.material)?.curve;
  return EC_KEY_SIZES.find((size) => CURVES[size] === curve) ?? null;
}

export function withEcKey(keys: readonly CryptoEcKey[], added: CryptoEcKey): CryptoEcKey[] {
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

export interface EcKeyPem {
  readonly publicPem: string;
  readonly privatePem: string;
}

export function exportEcKey(
  keys: readonly CryptoEcKey[], label: string, cipher: PemCipher, phrase: string,
): EcKeyPem | { readonly error: string } {
  const problem = passphraseProblem(phrase);
  if (problem) return { error: problem };
  const key = keys.find((candidate) => candidate.label === label);
  if (!key) return { error: `% Key pair ${label} does not exist` };
  if (!key.exportable) return { error: `% Key pair ${label} is not exportable` };
  return {
    publicPem: publicKeyToPem(publicKeyOf(key.privateKey)),
    privatePem: traditionalEncryptedKeyToPem(key.privateKey, phrase, PEM_CIPHER_NAMES[cipher], systemRandom),
  };
}

export function importEcKey(
  label: string, publicText: string, privateText: string, phrase: string, exportable: boolean, now: number,
): { readonly key: CryptoEcKey } | { readonly error: string } {
  const problem = passphraseProblem(phrase);
  if (problem) return { error: problem };
  const publicKey = pemToPublicKey(publicText);
  if (!publicKey) return { error: '% The public key PEM could not be read' };
  if (!isEncryptedPrivateKeyPem(privateText)) return { error: '% The private key PEM is not encrypted' };
  const privateKey = pemToPrivateKeyWithPassphrase(privateText, phrase);
  if (!privateKey) return { error: '% Unable to decrypt the private key: wrong password phrase or damaged PEM' };
  const size = ecKeySizeOf(privateKey);
  if (size === null) return { error: '% The private key is not an EC key of 256, 384 or 521 bits' };
  if (publicKeyOf(privateKey).material !== publicKey.material) return { error: '% The public key does not match the private key' };
  return { key: { label, size, generatedAtMs: now, exportable, privateKey } };
}

export interface KeyFileNames {
  readonly publicUrl: string;
  readonly privateUrl: string;
  readonly publicName: string;
  readonly privateName: string;
}

export function keyFileNames(url: string, label: string): KeyFileNames {
  const at = Math.max(url.lastIndexOf(':'), url.lastIndexOf('/')) + 1;
  const stem = url.slice(at) || label;
  const [publicName, privateName] = [`${stem}-sign.pub`, `${stem}-sign.prv`];
  return { publicName, privateName, publicUrl: `${url.slice(0, at)}${publicName}`, privateUrl: `${url.slice(0, at)}${privateName}` };
}
