import type { PkiPrivateKey } from '@/network/pki/PkiKeyPair';
import { materialToPrivateKey, privateKeyToMaterial } from '@/crypto/rsa';
import { routerRsaKey, type RouterRsaKey } from '../../../ipsec/RouterRsaKey';
import { SshHostKey } from '../../../protocols/ssh/SshHostKey';
import type { DeviceHostKeySpec } from '../../../protocols/ssh/server/DeviceHostKey';
import type { CiscoSecurityConfig, CryptoRsaKey, RsaKeyUsage } from '../security/CiscoSecurityConfig';
import { ecKeySizeOf, withEcKey } from './EcKeyPairs';
import type { ExportableKey, Refused } from './KeyPairPem';

export interface KeyStore {
  readonly security: CiscoSecurityConfig;
  readonly hostname: string;
}

export interface ImportedKeyPair {
  readonly label: string;
  readonly exportable: boolean;
  readonly generatedAtMs: number;
  readonly privateKey: PkiPrivateKey;
}

export interface KeyFamily {
  readonly usage: string;
  readonly fileSuffix: string;
  readonly importing: { readonly public: string; readonly private: string };
  find(store: KeyStore, label: string): ExportableKey | null;
  keep(store: KeyStore, imported: ImportedKeyPair): Refused | null;
}

export function rsaKeyOf(hostname: string, key: Pick<CryptoRsaKey, 'modulus' | 'material' | 'usage' | 'origin'>): RouterRsaKey | null {
  const origin = key.origin ?? hostname;
  if (key.material === undefined) return routerRsaKey(key.usage === 'encryption' ? `${origin}.encryption` : origin, key.modulus);
  const privateKey = materialToPrivateKey(key.material);
  return privateKey === null ? null : { privateKey, publicKey: { n: privateKey.n, e: privateKey.e } };
}

export function rsaHostKeySpecOf(hostname: string, pair: CryptoRsaKey | undefined): DeviceHostKeySpec {
  if (pair?.material === undefined) return { algorithm: 'ssh-rsa', bits: pair?.modulus, origin: pair?.origin };
  const read = (): SshHostKey | null => {
    const held = rsaKeyOf(hostname, pair);
    return held === null ? null : SshHostKey.ofRsa(held.privateKey, hostname);
  };
  return { algorithm: 'ssh-rsa', privateKeyFile: { tag: pair.material, read } };
}

export const EC_KEYS: KeyFamily = {
  usage: 'Signature',
  fileSuffix: '-sign',
  importing: { public: '% Importing public Signature key or certificate PEM file...', private: '% Importing private Signature key PEM file...' },
  find: ({ security }, label) => security.ecKeys.find((key) => key.label === label) ?? null,
  keep: ({ security }, { label, exportable, generatedAtMs, privateKey }) => {
    const size = ecKeySizeOf(privateKey);
    if (size === null) return { error: '% The private key is not an EC key of 256, 384 or 521 bits' };
    security.ecKeys = withEcKey(security.ecKeys, { label, size, generatedAtMs, exportable, privateKey });
    return null;
  },
};

export function withRsaKeys(known: readonly CryptoRsaKey[], added: readonly CryptoRsaKey[]): CryptoRsaKey[] {
  const replaced = (key: CryptoRsaKey): boolean => added.some(({ label, usage }) => label === key.label
    && (usage === key.usage || usage === 'general' || key.usage === 'general'));
  return [...known.filter((key) => !replaced(key)), ...added];
}

export function rsaRecordOf({ label, exportable, generatedAtMs, privateKey }: ImportedKeyPair, usage: RsaKeyUsage = 'general'): CryptoRsaKey | null {
  const key = privateKey.algorithm === 'rsa' ? materialToPrivateKey(privateKey.material) : null;
  return key === null ? null : { label, modulus: key.n.toString(2).length, usage, generatedAtMs, exportable, material: privateKey.material };
}

const rsaFamily = (kind: RsaKeyUsage, usage: string, fileSuffix: string, titled: string): KeyFamily => ({
  usage,
  fileSuffix,
  importing: { public: `% Importing public ${titled}key or certificate PEM file...`, private: `% Importing private ${titled}key PEM file...` },
  find: ({ security, hostname }, label) => {
    const record = security.cryptoKeys.find((key) => key.label === label && key.usage === kind);
    if (!record) return null;
    const key = rsaKeyOf(hostname, record);
    return { exportable: record.exportable === true, privateKey: key && { algorithm: 'rsa', material: privateKeyToMaterial(key.privateKey) } };
  },
  keep: ({ security }, imported) => {
    const record = rsaRecordOf(imported, kind);
    if (record === null) return { error: '% The private key is not an RSA key' };
    security.cryptoKeys = withRsaKeys(security.cryptoKeys, [record]);
    return null;
  },
});

export const RSA_FAMILIES: Readonly<Record<RsaKeyUsage, KeyFamily>> = {
  general: rsaFamily('general', 'General Purpose', '', ''),
  signature: rsaFamily('signature', 'Signature', '-sign', 'Signature '),
  encryption: rsaFamily('encryption', 'Encryption', '-encr', 'Encryption '),
};

const SPECIAL_USAGE: readonly KeyFamily[] = [RSA_FAMILIES.signature, RSA_FAMILIES.encryption];

export type KeyAlgorithm = 'ec' | 'rsa';

export function importedFamilies(algorithm: KeyAlgorithm, usage?: string): readonly KeyFamily[] {
  if (algorithm === 'ec') return [EC_KEYS];
  if (usage === 'usage-keys') return SPECIAL_USAGE;
  return [usage === 'signature' || usage === 'encryption' ? RSA_FAMILIES[usage] : RSA_FAMILIES.general];
}

export function exportedFamilies(algorithm: KeyAlgorithm, store: KeyStore, label: string): readonly KeyFamily[] {
  if (algorithm === 'ec') return [EC_KEYS];
  const held = SPECIAL_USAGE.filter((family) => family.find(store, label) !== null);
  return held.length > 0 ? held : [RSA_FAMILIES.general];
}
